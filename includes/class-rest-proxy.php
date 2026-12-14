<?php
// SPDX-License-Identifier: GPL-2.0-or-later

if (!defined('ABSPATH')) {
    exit;
}

/**
 * WP REST proxy endpoint — the ONLY transport the editor panel uses.
 *
 * Routes LLM API calls through the WP server so the browser-side panel can
 * reach external providers without being blocked by the Bricks editor's CSP
 * (which restricts connect-src).
 *
 * Note: streaming is NOT supported through this proxy; the proxy returns a
 * single JSON response.
 */
class BricksLikeme_REST_Proxy {

    const NAMESPACE = 'brickslikeme/v1';

    /**
     * Register the routes.
     */
    public static function register_routes(): void {
        register_rest_route(self::NAMESPACE, '/generate', [
            'methods'  => 'POST',
            'callback' => [__CLASS__, 'generate'],
            'permission_callback' => [__CLASS__, 'permission_check'],
        ]);
        register_rest_route(self::NAMESPACE, '/generate-batch', [
            'methods'  => 'POST',
            'callback' => [__CLASS__, 'generate_batch'],
            'permission_callback' => [__CLASS__, 'permission_check'],
        ]);
        register_rest_route(self::NAMESPACE, '/convert', [
            'methods'  => 'POST',
            'callback' => [__CLASS__, 'convert'],
            'permission_callback' => [__CLASS__, 'permission_check'],
        ]);
        register_rest_route(self::NAMESPACE, '/models', [
            'methods'  => 'POST',
            'callback' => [__CLASS__, 'list_models'],
            'permission_callback' => [__CLASS__, 'permission_check'],
        ]);
        register_rest_route(self::NAMESPACE, '/settings', [
            'methods'  => 'POST',
            'callback' => [__CLASS__, 'save_settings'],
            'permission_callback' => [__CLASS__, 'permission_check'],
        ]);
    }

    /**
     * Verify the requesting user has plugin access AND a valid WP REST nonce.
     *
     * The nonce check is CRITICAL: without it, any malicious site can POST to
     * this endpoint using the victim's browser cookies (CSRF) and burn their
     * API credits. WP REST API cookie auth alone does NOT prevent CSRF — an
     * attacker doesn't need to know the nonce, they just ride the session.
     */
    public static function permission_check(WP_REST_Request $req): bool {
        if (!BricksLikeme_Admin_Settings::user_can_use_plugin()) {
            return false;
        }
        // Verify WP REST nonce from X-WP-Nonce header OR _wpnonce param.
        $nonce = $req->get_header('x_wp_nonce');
        if (!$nonce) {
            $nonce = $req->get_param('_wpnonce');
        }
        return $nonce !== null && wp_verify_nonce($nonce, 'wp_rest') !== false;
    }

    /**
     * Forward a non-streaming generate request to the configured provider.
     *
     * Accepts:
     *   - prompt:        string (required)
     *   - provider:      string (any id in provider-config.php — the generated
     *                    table is the authority; unknown ids get a 400)
     *   - model:         string (optional, falls back to default for provider)
     *   - apiKey:        string (optional, overrides global key when present)
     *   - systemPrompt:  string (optional)
     *   - referenceImage:{ base64: string, mimeType: string } (optional)
     *
     * Returns a standardized envelope:
     *   { ok: true, content: string, usage: {...} }
     *   { ok: false, error: string }
     *
     * @param WP_REST_Request $req
     * @return WP_REST_Response|WP_Error
     */
    /**
     * Fixed-window rate limiter: max 60 upstream calls per 60-second window per user/IP.
     *
     * @param int $cost Number of upstream calls this request will issue.
     * @return WP_REST_Response|null 429 response when limited, null when allowed.
     */
    private static function check_rate_limit(int $cost = 1): ?WP_REST_Response {
        $cost = max(1, $cost);
        $ip = isset($_SERVER['REMOTE_ADDR']) ? sanitize_text_field($_SERVER['REMOTE_ADDR']) : 'unknown';
        $user_id = get_current_user_id();
        $bucket = ($user_id ?: $ip);
        $rate_key = 'brickslikeme_rate_' . $bucket;
        $window_key = 'brickslikeme_window_' . $bucket;
        $now = time();
        $window_start = (int) get_transient($window_key);
        $count = (int) get_transient($rate_key);

        if ($window_start === 0 || ($now - $window_start) > 60) {
            set_transient($rate_key, $cost, 120);
            set_transient($window_key, $now, 120);
            return null;
        }

        if ($count >= 60 || ($count + $cost) > 60) {
            return new WP_REST_Response([
                'ok'    => false,
                'error' => __('Rate limit exceeded. Max 60 requests per minute.', 'bricks-likeme'),
            ], 429);
        }

        set_transient($rate_key, $count + $cost, 120);
        return null;
    }

    /**
     * Parse an upstream provider HTTP response into a normalized item result.
     *
     * @param string $provider
     * @param string $model
     * @param int    $code
     * @param string $resp_body
     * @return array<string, mixed>
     */
    private static function parse_provider_response(string $provider, string $model, int $code, string $resp_body): array {
        $decoded = json_decode($resp_body, true);

        if ($code !== 200) {
            $error_msg = is_array($decoded) ? ($decoded['error']['message'] ?? wp_strip_all_tags($resp_body)) : wp_strip_all_tags($resp_body);
            if (!is_string($error_msg)) {
                $error_msg = wp_strip_all_tags((string) wp_json_encode($error_msg));
            }
            $error_msg = trim(mb_substr($error_msg, 0, 500));
            if ($error_msg === '') {
                $error_msg = 'Provider answered HTTP ' . (int) $code
                    . ' with no error details — upstream gateway error, often transient. Try again; if it persists, the provider/model is down.';
            }
            return [
                'ok'     => false,
                'error'  => $error_msg,
                'status' => $code ?: 502,
            ];
        }

        $content = '';
        $usage = ['promptTokens' => 0, 'completionTokens' => 0];
        $protocol = self::provider_protocol($provider);

        if ($protocol === 'gemini') {
            foreach ($decoded['candidates'][0]['content']['parts'] ?? [] as $part) {
                $content .= $part['text'] ?? '';
            }
            $usage = [
                'promptTokens'     => $decoded['usageMetadata']['promptTokenCount'] ?? 0,
                'completionTokens' => $decoded['usageMetadata']['candidatesTokenCount'] ?? 0,
            ];
        } elseif ($protocol === 'anthropic') {
            foreach ($decoded['content'] ?? [] as $block) {
                if (is_array($block) && ($block['type'] ?? '') === 'text') {
                    $content .= $block['text'] ?? '';
                }
            }
            $usage = [
                'promptTokens'     => $decoded['usage']['input_tokens'] ?? 0,
                'completionTokens' => $decoded['usage']['output_tokens'] ?? 0,
            ];
        } else {
            foreach ($decoded['choices'] ?? [] as $choice) {
                $msg_content = $choice['message']['content'] ?? '';
                if (is_string($msg_content)) {
                    $content .= $msg_content;
                } elseif (is_array($msg_content)) {
                    foreach ($msg_content as $part) {
                        $content .= is_array($part) ? (string) ($part['text'] ?? '') : '';
                    }
                }
            }
            $usage = [
                'promptTokens'     => $decoded['usage']['prompt_tokens'] ?? 0,
                'completionTokens' => $decoded['usage']['completion_tokens'] ?? 0,
            ];
        }

        self::log_usage();

        if ($content === '') {
            $finish = $decoded['choices'][0]['finish_reason']
                ?? ($decoded['stop_reason'] ?? ($decoded['candidates'][0]['finishReason'] ?? ''));
            $finish = is_string($finish) ? $finish : '';
            $diag = 'Provider returned an empty completion'
                . ($finish !== '' ? " (finish_reason: {$finish})" : '')
                . '. Try a different model or raise the token limit.';
            return [
                'ok'     => false,
                'error'  => $diag,
                'status' => 502,
            ];
        }

        $finish_reason = '';
        if (isset($decoded['choices'][0]['finish_reason'])) {
            $finish_reason = is_string($decoded['choices'][0]['finish_reason']) ? $decoded['choices'][0]['finish_reason'] : '';
        } elseif (isset($decoded['stop_reason'])) {
            $finish_reason = is_string($decoded['stop_reason']) ? str_replace('max_tokens', 'length', $decoded['stop_reason']) : '';
        } elseif (isset($decoded['candidates'][0]['finishReason'])) {
            $fr = $decoded['candidates'][0]['finishReason'];
            $finish_reason = is_string($fr) ? strtolower($fr) : '';
            if ($finish_reason === 'max_tokens') {
                $finish_reason = 'length';
            }
        }

        return [
            'ok'           => true,
            'content'      => $content,
            'finishReason' => $finish_reason,
            'status'       => 200,
            'usage'        => array_merge($usage, ['provider' => $provider, 'model' => $model]),
        ];
    }

    /**
     * Resolve the upstream chat endpoint URL for a provider + model + API key.
     *
     * @param string $provider
     * @param string $model
     * @param string $api_key
     * @return string
     */
    private static function resolve_endpoint(string $provider, string $model, string $api_key): string {
        if (self::provider_protocol($provider) === 'gemini') {
            $cfg = self::provider_table()[$provider];
            return $cfg['baseUrl'] . '/models/' . rawurlencode($model) . ':generateContent?key=' . rawurlencode($api_key);
        }
        return self::endpoint_for($provider);
    }

    public static function generate(WP_REST_Request $req) {
        $limited = self::check_rate_limit(1);
        if ($limited !== null) {
            return $limited;
        }

        $body = json_decode($req->get_body(), true);
        if (!is_array($body)) {
            return new WP_REST_Response(['ok' => false, 'error' => __('Invalid JSON body', 'bricks-likeme')], 400);
        }

        // Full-page generations run 1-3 minutes. Shared hosts kill PHP at
        // max_execution_time (often 30-60s) mid-wait and the gateway then
        // answers 502 with an HTML body. Extend our slice as far as the host
        // allows — @ because locked-down hosts reject it loudly.
        if (function_exists('set_time_limit')) {
            @set_time_limit(240);
        }

        // Sanitize all incoming fields. We intentionally do NOT use
        // sanitize_textarea_field() on the prompt — it strips HTML entities
        // (<, >, &) that the LLM legitimately needs to see in code-gen prompts.
        $prompt = isset($body['prompt']) && is_string($body['prompt']) ? $body['prompt'] : '';
        // Hyphens are legal provider id characters (zai-coding-cn,
        // qwen-token-plan, …) — stripping them would break table lookups.
        $provider = isset($body['provider']) && is_string($body['provider'])
            ? preg_replace('/[^a-z-]/', '', strtolower($body['provider']))
            : get_option('brickslikeme_provider', 'openai');
        $provider = self::migrate_provider($provider);
        // Whitelist guard: an unknown id (typo, retired id the migration
        // table doesn't know) must NOT fall through to endpoint_for()'s
        // openai fallback — that would silently route the user's key to a
        // provider they didn't choose. Fail loudly instead.
        if (!isset(self::provider_table()[$provider])) {
            return new WP_REST_Response(['ok' => false, 'error' => 'Unknown provider: ' . $provider], 400);
        }
        $model = isset($body['model']) && is_string($body['model'])
            ? sanitize_text_field($body['model'])
            : get_option('brickslikeme_model', '');
        $system_prompt = isset($body['systemPrompt']) && is_string($body['systemPrompt']) ? $body['systemPrompt'] : '';
        $reference_image = isset($body['referenceImage']) ? $body['referenceImage'] : null;
        $json_mode = !empty($body['jsonMode']);
        $max_tokens = isset($body['maxTokens']) && is_numeric($body['maxTokens']) ? (int) $body['maxTokens'] : null;

        // Sanitize API key. Empty string falls back to the server-side global key.
        $api_key = isset($body['apiKey']) && is_string($body['apiKey'])
            ? sanitize_text_field($body['apiKey'])
            : '';
        if (!$api_key) {
            $api_key = self::get_api_key();
        }

        // Normalize model aliases (e.g. "sonnet" -> "claude-sonnet-4-6") and
        // fall back to a sane per-provider default when none is supplied.
        $model = self::resolve_model($provider, $model);

        if (!$api_key) {
            return new WP_REST_Response(['ok' => false, 'error' => __('No API key', 'bricks-likeme')], 400);
        }
        if (!$prompt || strlen(trim($prompt)) < 10) {
            return new WP_REST_Response(['ok' => false, 'error' => __('Prompt too short', 'bricks-likeme')], 400);
        }

        $endpoint = self::resolve_endpoint($provider, $model, $api_key);
        $request_body = self::build_request_body($provider, $model, $prompt, $system_prompt, $reference_image, $json_mode, $max_tokens);

        $response = wp_remote_post($endpoint, [
            // 2.0.5.7: aligned with the set_time_limit(240) above (was 120 —
            // our own socket gave up before the PHP limit we asked for).
            // 220, not 240, to leave room for response handling before the
            // PHP timer fires.
            'timeout' => 220,
            'headers' => self::headers_for($provider, $api_key),
            'body'    => wp_json_encode($request_body),
        ]);

        if (is_wp_error($response)) {
            return new WP_REST_Response(['ok' => false, 'error' => $response->get_error_message()], 502);
        }

        $code = (int) wp_remote_retrieve_response_code($response);
        $resp_body = (string) wp_remote_retrieve_body($response);
        $parsed = self::parse_provider_response($provider, $model, $code, $resp_body);

        if (empty($parsed['ok'])) {
            return new WP_REST_Response(['ok' => false, 'error' => $parsed['error']], (int) ($parsed['status'] ?? 502));
        }

        return new WP_REST_Response([
            'ok'           => true,
            'content'      => $parsed['content'],
            'finishReason' => $parsed['finishReason'],
            'usage'        => $parsed['usage'],
        ], 200);
    }

    /**
     * Fan out up to 10 non-streaming generate requests concurrently via curl_multi
     * (falling back to sequential wp_remote_post when curl_multi_init is absent).
     *
     * Request:
     *   { provider, model, apiKey?, jsonMode?: bool,
     *     requests: Array<{ prompt?: string; userMessage?: string; systemPrompt?: string; maxTokens?: number; jsonMode?: bool }> }
     *
     * Response (200):
     *   { ok: true, results: Array<{ ok: bool; content?: string; finishReason?: string; error?: string; status?: number; usage?: {...} }> }
     *
     * @param WP_REST_Request $req
     * @return WP_REST_Response
     */
    public static function generate_batch(WP_REST_Request $req): WP_REST_Response {
        // Layer 1 anti-crack gate: batch generation is strictly Pro-only and
        // requires a server-verified active Pro license.
        if (defined('BRICKS_LIKEME_LITE') && BRICKS_LIKEME_LITE) {
            return new WP_REST_Response([
                'ok'    => false,
                'error' => __('Batch generation is available in Bricks Likeme Pro only.', 'bricks-likeme'),
                'code'  => 'pro_license_required',
            ], 403);
        }
        if (!class_exists('BricksLikeme_License') || !BricksLikeme_License::is_pro_active()) {
            return new WP_REST_Response([
                'ok'    => false,
                'error' => __('An active Pro license is required for batch generation.', 'bricks-likeme'),
                'code'  => 'pro_license_required',
            ], 403);
        }

        $body = json_decode($req->get_body(), true);
        if (!is_array($body)) {
            return new WP_REST_Response(['ok' => false, 'error' => __('Invalid JSON body', 'bricks-likeme')], 400);
        }

        $items = $body['requests'] ?? null;
        if (!is_array($items) || count($items) === 0) {
            return new WP_REST_Response(['ok' => false, 'error' => __('Batch requests array is required.', 'bricks-likeme')], 400);
        }
        if (count($items) > 10) {
            return new WP_REST_Response(['ok' => false, 'error' => __('Batch size cannot exceed 10 requests.', 'bricks-likeme')], 400);
        }

        $limited = self::check_rate_limit(count($items));
        if ($limited !== null) {
            return $limited;
        }

        if (function_exists('set_time_limit')) {
            @set_time_limit(240);
        }

        $provider = isset($body['provider']) && is_string($body['provider'])
            ? preg_replace('/[^a-z-]/', '', strtolower($body['provider']))
            : get_option('brickslikeme_provider', 'openai');
        $provider = self::migrate_provider($provider);
        if (!isset(self::provider_table()[$provider])) {
            return new WP_REST_Response(['ok' => false, 'error' => 'Unknown provider: ' . $provider], 400);
        }

        $model = isset($body['model']) && is_string($body['model'])
            ? sanitize_text_field($body['model'])
            : get_option('brickslikeme_model', '');
        $model = self::resolve_model($provider, $model);

        $api_key = isset($body['apiKey']) && is_string($body['apiKey'])
            ? sanitize_text_field($body['apiKey'])
            : '';
        if (!$api_key) {
            $api_key = self::get_api_key();
        }
        if (!$api_key) {
            return new WP_REST_Response(['ok' => false, 'error' => __('No API key', 'bricks-likeme')], 400);
        }

        $top_json_mode = !empty($body['jsonMode']);
        $endpoint = self::resolve_endpoint($provider, $model, $api_key);
        $headers_map = self::headers_for($provider, $api_key);

        $results = array_fill(0, count($items), null);
        $payloads = [];

        foreach ($items as $idx => $item) {
            if (!is_array($item)) {
                $results[$idx] = ['ok' => false, 'error' => __('Invalid request item', 'bricks-likeme'), 'status' => 400];
                continue;
            }
            $prompt = '';
            if (isset($item['userMessage']) && is_string($item['userMessage']) && trim($item['userMessage']) !== '') {
                $prompt = $item['userMessage'];
            } elseif (isset($item['prompt']) && is_string($item['prompt'])) {
                $prompt = $item['prompt'];
            }
            if (strlen(trim($prompt)) < 2) {
                $results[$idx] = ['ok' => false, 'error' => __('Prompt too short', 'bricks-likeme'), 'status' => 400];
                continue;
            }
            $sys = isset($item['systemPrompt']) && is_string($item['systemPrompt']) ? $item['systemPrompt'] : '';
            $item_json = array_key_exists('jsonMode', $item) ? !empty($item['jsonMode']) : $top_json_mode;
            $item_max_tokens = isset($item['maxTokens']) && is_numeric($item['maxTokens']) ? (int) $item['maxTokens'] : null;

            $req_body = self::build_request_body($provider, $model, $prompt, $sys, null, $item_json, $item_max_tokens);
            $payloads[$idx] = wp_json_encode($req_body);
        }

        if (!empty($payloads)) {
            if (function_exists('curl_multi_init') && function_exists('curl_init')) {
                $mh = curl_multi_init();
                $handles = [];
                $curl_headers = [];
                foreach ($headers_map as $hk => $hv) {
                    $curl_headers[] = $hk . ': ' . $hv;
                }
                $ca_bundle = (defined('ABSPATH') && defined('WPINC')) ? (ABSPATH . WPINC . '/certificates/ca-bundle.crt') : '';
                $has_ca = ($ca_bundle !== '' && file_exists($ca_bundle));

                foreach ($payloads as $idx => $encoded_body) {
                    $ch = curl_init($endpoint);
                    curl_setopt($ch, CURLOPT_POST, true);
                    curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
                    curl_setopt($ch, CURLOPT_HTTPHEADER, $curl_headers);
                    curl_setopt($ch, CURLOPT_POSTFIELDS, $encoded_body);
                    curl_setopt($ch, CURLOPT_TIMEOUT, 220);
                    curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 20);
                    curl_setopt($ch, CURLOPT_SSL_VERIFYPEER, true);
                    curl_setopt($ch, CURLOPT_SSL_VERIFYHOST, 2);
                    if ($has_ca) {
                        curl_setopt($ch, CURLOPT_CAINFO, $ca_bundle);
                    }
                    curl_multi_add_handle($mh, $ch);
                    $handles[$idx] = $ch;
                }

                $running = null;
                do {
                    $status = curl_multi_exec($mh, $running);
                    if ($running > 0) {
                        $selected = curl_multi_select($mh, 1.0);
                        if ($selected === -1) {
                            usleep(10000);
                        }
                    }
                } while ($running > 0 && $status === CURLM_OK);

                foreach ($handles as $idx => $ch) {
                    $curl_err = curl_error($ch);
                    $http_code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
                    $resp_body = curl_multi_getcontent($ch);
                    curl_multi_remove_handle($mh, $ch);
                    curl_close($ch);

                    if ($curl_err !== '' || $resp_body === false) {
                        $results[$idx] = [
                            'ok'     => false,
                            'error'  => $curl_err !== '' ? $curl_err : __('Upstream request failed', 'bricks-likeme'),
                            'status' => 502,
                        ];
                    } else {
                        $results[$idx] = self::parse_provider_response($provider, $model, $http_code, (string) $resp_body);
                    }
                }
                curl_multi_close($mh);
            } else {
                // Fallback when PHP curl_multi extension is unavailable.
                foreach ($payloads as $idx => $encoded_body) {
                    $response = wp_remote_post($endpoint, [
                        'timeout' => 220,
                        'headers' => $headers_map,
                        'body'    => $encoded_body,
                    ]);
                    if (is_wp_error($response)) {
                        $results[$idx] = [
                            'ok'     => false,
                            'error'  => $response->get_error_message(),
                            'status' => 502,
                        ];
                    } else {
                        $code = (int) wp_remote_retrieve_response_code($response);
                        $resp_body = (string) wp_remote_retrieve_body($response);
                        $results[$idx] = self::parse_provider_response($provider, $model, $code, $resp_body);
                    }
                }
            }
        }

        return new WP_REST_Response([
            'ok'      => true,
            'results' => array_values($results),
        ], 200);
    }

    /**
     * Bump call-count options. Rollover the month total when the calendar
     * month changes. Cost-per-call is intentionally 0 here because the proxy
     * response envelope doesn't carry a reliable USD figure — totals are
     * call counts, not dollars. Kept in wp_options for the admin dashboard.
     *
     * @return void
     */
    private static function log_usage(): void {
        $total = (float) get_option('brickslikeme_usage_total', '0');
        $month = get_option('brickslikeme_usage_month', gmdate('Y-m'));
        $current_month = gmdate('Y-m');
        if ($month !== $current_month) {
            $month = $current_month;
            update_option('brickslikeme_usage_month', $month);
            update_option('brickslikeme_usage_month_total', '0');
        }
        $month_total = (float) get_option('brickslikeme_usage_month_total', '0');

        update_option('brickslikeme_usage_total', (string) ($total + 1));
        update_option('brickslikeme_usage_month_total', (string) ($month_total + 1));
    }

    /**
     * List available model IDs for a provider, so the API-key modal can offer
     * a datalist instead of forcing users to type model IDs from memory.
     *
     * Accepts:
     *   - provider: string (any id in provider-config.php; unknown ids get a 400)
     *   - apiKey:   string (optional, falls back to the global key)
     *
     * Returns { ok: true, models: string[] } or { ok: false, error: string }.
     * POST (like /generate) so the key never lands in an access log via the
     * query string. Providers without a documented list endpoint (MiniMax)
     * return a clear error and the UI falls back to free-text input.
     *
     * @param WP_REST_Request $req
     * @return WP_REST_Response
     */
    public static function list_models(WP_REST_Request $req): WP_REST_Response {
        $body = json_decode($req->get_body(), true);
        if (!is_array($body)) {
            return new WP_REST_Response(['ok' => false, 'error' => __('Invalid JSON body', 'bricks-likeme')], 400);
        }

        // Hyphens are legal provider id characters — see generate().
        $provider = isset($body['provider']) && is_string($body['provider'])
            ? preg_replace('/[^a-z-]/', '', strtolower($body['provider']))
            : '';
        $provider = self::migrate_provider($provider);
        // Same whitelist as generate(): an unknown id must not fall through
        // to the openai fallback with the caller's key attached.
        if (!isset(self::provider_table()[$provider])) {
            return new WP_REST_Response(['ok' => false, 'error' => 'Unknown provider: ' . $provider], 400);
        }
        // Fall back to the saved encrypted WP global key when no explicit key
        // is supplied (e.g. Bricks editor modal or WP Settings page with a
        // server-saved key left blank in the password field).
        $api_key = isset($body['apiKey']) && is_string($body['apiKey'])
            ? trim(sanitize_text_field($body['apiKey']))
            : '';
        if ($api_key === '') {
            $api_key = self::get_api_key();
        }
        if ($api_key === '') {
            return new WP_REST_Response(['ok' => false, 'error' => __('No API key', 'bricks-likeme')], 400);
        }

        // Rate limit: 10 requests per fixed 60-second window per user/IP —
        // same fixed-window pattern as /generate but tighter, since a list
        // fetch is one click, never part of a generation loop.
        $ip = isset($_SERVER['REMOTE_ADDR']) ? sanitize_text_field($_SERVER['REMOTE_ADDR']) : 'unknown';
        $bucket = get_current_user_id() ?: $ip;
        $rate_key = 'brickslikeme_models_rate_' . $bucket;
        $window_key = 'brickslikeme_models_window_' . $bucket;
        $now = time();
        $window_start = (int) get_transient($window_key);
        $count = (int) get_transient($rate_key);
        if ($window_start === 0 || ($now - $window_start) > 60) {
            set_transient($rate_key, 1, 120);
            set_transient($window_key, $now, 120);
        } else {
            if ($count >= 10) {
                return new WP_REST_Response([
                    'ok'    => false,
                    'error' => __('Rate limit exceeded. Max 10 model-list requests per minute.', 'bricks-likeme'),
                ], 429);
            }
            set_transient($rate_key, $count + 1, 120);
        }

        $url = self::models_endpoint_for($provider);
        if ($url === '') {
            return new WP_REST_Response([
                'ok'    => false,
                'error' => __('This provider does not support model listing.', 'bricks-likeme'),
            ], 400);
        }
        if (self::provider_protocol($provider) === 'gemini') {
            // Gemini auth goes in the query string (?key=...), not a header.
            $url .= '?key=' . rawurlencode($api_key);
        }

        $response = wp_remote_get($url, [
            'timeout' => 30,
            // Cap the body an external endpoint can make us buffer (same
            // 4MB ceiling the reference harness uses for /models probes).
            'limit_response_size' => 4 * 1024 * 1024,
            'headers' => self::headers_for($provider, $api_key),
        ]);
        if (is_wp_error($response)) {
            return new WP_REST_Response(['ok' => false, 'error' => $response->get_error_message()], 502);
        }

        $code = wp_remote_retrieve_response_code($response);
        $decoded = json_decode(wp_remote_retrieve_body($response), true);
        if ($code !== 200 || !is_array($decoded)) {
            $error_msg = $decoded['error']['message'] ?? '';
            if (!is_string($error_msg) || $error_msg === '') {
                // A 200 that isn't a JSON array = truncated (limit_response_size
                // cuts without erroring) or non-JSON body — "HTTP 200" as an
                // error message would read as self-contradicting.
                $error_msg = $code === 200
                    ? __('Provider returned an unreadable response (too large or not JSON).', 'bricks-likeme')
                    : 'HTTP ' . $code;
            }
            // Never send an error envelope with a 2xx status (a 200 with a
            // non-JSON body lands here too) — force a gateway error code.
            return new WP_REST_Response(
                ['ok' => false, 'error' => mb_substr(wp_strip_all_tags($error_msg), 0, 300)],
                ($code && $code !== 200) ? $code : 502
            );
        }

        // Normalize the two list shapes:
        //   OpenAI-compatible  → { data:   [ { id: "..." } ] }
        //   Gemini             → { models: [ { name: "models/...", supportedGenerationMethods: [...] } ] }
        //   Anthropic          → { data:   [ { id: "..." } ] }
        $models = [];
        if (self::provider_protocol($provider) === 'gemini') {
            // is_array on the outer field: a 200 JSON body with a non-array
            // "models" value must yield an empty list, not a foreach warning.
            foreach ((is_array($decoded['models'] ?? null) ? $decoded['models'] : []) as $m) {
                if (!is_array($m)) {
                    continue;
                }
                // Keep only chat-capable models (skip embeddings/tts/aqa).
                // Accept streamGenerateContent too — some models only list
                // the streaming variant but still work for generateContent.
                // A MISSING caps field means "no info" — keep the model,
                // matching the JS-side extractModelIds() behavior.
                $caps = $m['supportedGenerationMethods'] ?? null;
                if (
                    is_array($caps)
                    && !in_array('generateContent', $caps, true)
                    && !in_array('streamGenerateContent', $caps, true)
                ) {
                    continue;
                }
                $id = is_string($m['name'] ?? null) ? preg_replace('#^models/#', '', $m['name']) : '';
                if ($id !== '') {
                    $models[] = $id;
                }
            }
        } else {
            foreach ((is_array($decoded['data'] ?? null) ? $decoded['data'] : []) as $m) {
                $id = is_array($m) && is_string($m['id'] ?? null) ? $m['id'] : '';
                if ($id !== '') {
                    $models[] = $id;
                }
            }
        }

        $models = array_values(array_unique($models));
        sort($models, SORT_NATURAL | SORT_FLAG_CASE);
        // Cap the payload — OpenRouter returns 300+ entries; 400 is plenty for a datalist.
        if (count($models) > 400) {
            $models = array_slice($models, 0, 400);
        }

        return new WP_REST_Response([
            'ok'        => true,
            'models'    => $models,
            'liveCount' => count($models),
        ], 200);
    }

    /**
     * Persist provider/model (and optional encrypted API key) changes from the
     * Bricks editor modal back to WordPress options when the user has
     * `manage_options`. Non-admin editor users get a clean 200 with
     * `savedToWp: false` so their browser-local choice still works.
     *
     * @param WP_REST_Request $req
     * @return WP_REST_Response
     */
    public static function save_settings(WP_REST_Request $req): WP_REST_Response {
        $body = json_decode($req->get_body(), true);
        if (!is_array($body)) {
            return new WP_REST_Response(['ok' => false, 'error' => __('Invalid JSON body', 'bricks-likeme')], 400);
        }

        $provider = isset($body['provider']) && is_string($body['provider'])
            ? preg_replace('/[^a-z-]/', '', strtolower($body['provider']))
            : get_option('brickslikeme_provider', 'openai');
        $provider = self::migrate_provider($provider);
        if (!isset(self::provider_table()[$provider])) {
            return new WP_REST_Response(['ok' => false, 'error' => 'Unknown provider: ' . $provider], 400);
        }

        $model = isset($body['model']) && is_string($body['model'])
            ? trim(sanitize_text_field($body['model']))
            : '';
        $api_key = isset($body['apiKey']) && is_string($body['apiKey'])
            ? trim(sanitize_text_field($body['apiKey']))
            : '';

        $saved_to_wp = false;
        if (current_user_can('manage_options')) {
            if ($api_key !== '') {
                $encrypted = BricksLikeme_Admin_Settings::encrypt($api_key);
                if ($encrypted === '') {
                    return new WP_REST_Response([
                        'ok'    => false,
                        'error' => __('Could not encrypt API key: AUTH_KEY missing or openssl extension failed. Key was NOT saved.', 'bricks-likeme'),
                    ], 500);
                }
                update_option('brickslikeme_global_api_key', $encrypted);
            }
            update_option('brickslikeme_provider', $provider);
            update_option('brickslikeme_model', $model);
            update_option('brickslikeme_settings_updated_at', time());
            $saved_to_wp = true;
        }

        return new WP_REST_Response([
            'ok'                => true,
            'savedToWp'         => $saved_to_wp,
            'provider'          => $provider,
            'model'             => $model,
            'hasGlobalKey'      => get_option('brickslikeme_global_api_key', '') !== '',
            'settingsUpdatedAt' => (int) get_option('brickslikeme_settings_updated_at', 0),
        ], 200);
    }

    /**
     * The generated provider table (label / baseUrl / chatPath / modelsUrl /
     * protocol / default / models / aliases), shared with class-assets.php
     * and class-admin-settings.php. providers.json is the source of truth.
     *
     * @return array<string, array<string, mixed>>
     */
    private static function provider_table(): array {
        // The generated file DEFINES brickslikeme_provider_config() and only
        // require_once-ing it would be enough — but a second include of a
        // returning file in the same request evaluates to `true`, which
        // fataled here under the `: array` return type (2.0.5 shipped that
        // bug: HTTP 500 on every generate, all providers). Always take the
        // value from the function; never from the include expression.
        require_once __DIR__ . '/provider-config.php';
        return brickslikeme_provider_config();
    }

    /**
     * Map retired provider ids to their current canonical id, so a saved
     * settings row / stored auth from an older build keeps working.
     *
     * @param string $provider
     * @return string
     */
    public static function migrate_provider(string $provider): string {
        // 2.0.5: 'moonshot' renamed to 'moonshotai-cn' (dsh catalog naming).
        if ($provider === 'moonshot') {
            return 'moonshotai-cn';
        }
        return $provider;
    }

    /**
     * Wire protocol for a provider ('openai' | 'anthropic' | 'gemini'),
     * from the generated table. Drives header auth and payload shape —
     * coding-plan gateways (kimi-coding, vercel-ai-gateway) speak the
     * Anthropic Messages protocol, not OpenAI chat-completions.
     *
     * @param string $provider
     * @return string
     */
    private static function provider_protocol(string $provider): string {
        $cfg = self::provider_table()[$provider] ?? null;
        return is_string($cfg['protocol'] ?? null) ? $cfg['protocol'] : 'openai';
    }

    /**
     * Model-list endpoint per provider ('' = provider has no public list API;
     * the pickers then rely on the built-in catalog alone). From the
     * generated table — verified live where marked in providers.json.
     *
     * @param string $provider
     * @return string
     */
    private static function models_endpoint_for(string $provider): string {
        $cfg = self::provider_table()[$provider] ?? null;
        // '' stays '' — a known catalog-only provider (vercel-ai-gateway)
        // must hit the "does not support model listing" branch, NOT be
        // silently routed at OpenAI with a foreign key.
        return is_string($cfg['modelsUrl'] ?? null) ? $cfg['modelsUrl'] : '';
    }

    /**
     * Stub: deterministic conversion runs client-side. Returns 501 to indicate server-side not implemented.
     *
     * @param WP_REST_Request $req
     * @return WP_REST_Response
     */
    public static function convert(WP_REST_Request $req): WP_REST_Response {
        return new WP_REST_Response([
            'ok'      => false,
            'message' => __('Server-side convert not implemented. Use browser-direct mode.', 'bricks-likeme'),
        ], 501);
    }

    /**
     * Get the global API key (decrypted).
     *
     * @return string
     */
    private static function get_api_key(): string {
        $encrypted = get_option('brickslikeme_global_api_key', '');
        if (!$encrypted) {
            return '';
        }
        return BricksLikeme_Admin_Settings::decrypt($encrypted);
    }

    /**
     * Chat endpoint URL — baseUrl + chatPath from the generated provider
     * table. Gemini is the one exception: generate() overrides this with a
     * model-in-path, key-in-query URL. Adding a provider to providers.json
     * routes it here with no code change (the 2.0.5 dsh alignment: coding-
     * plan bases like api.z.ai/api/coding/paas/v4 live in the table, not in
     * a switch).
     *
     * @param string $provider
     * @return string
     */
    private static function endpoint_for(string $provider): string {
        $cfg = self::provider_table()[$provider] ?? null;
        if (is_string($cfg['baseUrl'] ?? null)) {
            return $cfg['baseUrl'] . ($cfg['chatPath'] ?? '');
        }
        return self::provider_table()['openai']['baseUrl'] . self::provider_table()['openai']['chatPath'];
    }

    /**
     * Provider-specific headers.
     *
     * @param string $provider
     * @param string $api_key
     * @return array
     */
    private static function headers_for(string $provider, string $api_key): array {
        $common = ['Content-Type' => 'application/json'];
        $protocol = self::provider_protocol($provider);
        if ($protocol === 'anthropic') {
            // Anthropic Messages protocol — Anthropic itself plus the
            // coding-plan gateways (kimi-coding, minimax-coding, vercel-ai-gateway).
            // Dual auth header: x-api-key is the Anthropic standard, but the
            // MiniMax Token Plan realm is documented for ANTHROPIC_AUTH_TOKEN
            // (Authorization: Bearer) — sending both authenticates against
            // either flavour without breaking gateways that only read one.
            return array_merge($common, [
                'x-api-key'         => $api_key,
                'Authorization'     => 'Bearer ' . $api_key,
                'anthropic-version' => '2023-06-01',
            ]);
        }
        if ($provider === 'openrouter') {
            // Attribution headers for OpenRouter's app directory.
            return array_merge($common, [
                'Authorization'  => 'Bearer ' . $api_key,
                'HTTP-Referer'   => home_url(),
                'X-Title'        => 'Bricks Likeme',
            ]);
        }
        if ($protocol === 'gemini') {
            // Gemini auth goes in the query string (?key=...), not a header.
            return $common;
        }
        return array_merge($common, ['Authorization' => 'Bearer ' . $api_key]);
    }

    /**
     * Build the provider request body, including optional system prompt,
     * reference image, JSON mode, and max_tokens override.
     *
     * @param string       $provider
     * @param string       $model
     * @param string       $prompt
     * @param string       $system_prompt
     * @param array|null   $reference_image  { base64: string, mimeType: string }
     * @param bool         $json_mode
     * @param int|null     $max_tokens_override
     * @return array
     */
    private static function build_request_body(
        string $provider,
        string $model,
        string $prompt,
        string $system_prompt,
        ?array $reference_image,
        bool $json_mode = false,
        ?int $max_tokens_override = null
    ): array {
        $messages = [];
        if ($system_prompt) {
            $messages[] = ['role' => 'system', 'content' => $system_prompt];
        }

        // Build user message with optional image (OpenAI-compatible vision format).
        if ($reference_image && isset($reference_image['base64'])) {
            $mime = $reference_image['mimeType'] ?? 'image/jpeg';
            $messages[] = [
                'role'    => 'user',
                'content' => [
                    ['type' => 'text', 'text' => $prompt],
                    ['type' => 'image_url', 'image_url' => [
                        'url' => 'data:' . $mime . ';base64,' . $reference_image['base64'],
                    ]],
                ],
            ];
        } else {
            $messages[] = ['role' => 'user', 'content' => $prompt];
        }

        $cfg = self::request_cfg($provider, $model);
        $resolved_max_tokens = ($max_tokens_override !== null && $max_tokens_override > 0)
            ? min(65536, $max_tokens_override)
            : ($cfg['maxTokens'] ?? 8192);

        if (self::provider_protocol($provider) === 'gemini') {
            // Gemini: systemInstruction + contents[].parts[] (text or inlineData).
            // Parts use bare keys ({"text": ...} / {"inlineData": ...}), no "type" wrapper.
            $parts = [];
            if ($reference_image && isset($reference_image['base64'])) {
                $parts[] = ['inlineData' => [
                    'mimeType' => $reference_image['mimeType'] ?? 'image/jpeg',
                    'data'     => $reference_image['base64'],
                ]];
            }
            $parts[] = ['text' => $prompt];
            $body = ['contents' => [['role' => 'user', 'parts' => $parts]]];
            if ($system_prompt) {
                // Never send null — Gemini rejects explicit null object fields.
                $body['systemInstruction'] = ['parts' => [['text' => $system_prompt]]];
            }
            $gen_cfg = [];
            if ($max_tokens_override !== null && $max_tokens_override > 0) {
                $gen_cfg['maxOutputTokens'] = $resolved_max_tokens;
            }
            if ($json_mode) {
                $gen_cfg['responseMimeType'] = 'application/json';
            }
            if (!empty($gen_cfg)) {
                $body['generationConfig'] = $gen_cfg;
            }
            return $body;
        }

        if (self::provider_protocol($provider) === 'anthropic') {
            // Anthropic Messages protocol — Anthropic itself plus the
            // coding-plan gateways. Emit system as a prompt-cached content block
            // array when non-empty so repeated batch sections hit ephemeral cache.
            $content = [];
            if ($reference_image && isset($reference_image['base64'])) {
                $content[] = [
                    'type'      => 'image',
                    'source'    => [
                        'type'       => 'base64',
                        'media_type' => $reference_image['mimeType'] ?? 'image/jpeg',
                        'data'       => $reference_image['base64'],
                    ],
                ];
            }
            $content[] = ['type' => 'text', 'text' => $prompt];
            $body = [
                'model'      => $model,
                'max_tokens' => $resolved_max_tokens,
                'messages'   => [['role' => 'user', 'content' => $content]],
            ];
            if ($system_prompt !== '') {
                $body['system'] = [[
                    'type'          => 'text',
                    'text'          => $system_prompt,
                    'cache_control' => ['type' => 'ephemeral'],
                ]];
            }
            // Disable hidden thinking on MiniMax Token Plan Anthropic gateways
            // so M3 doesn't burn 7-8k tokens before emitting the first JSON char.
            if ($provider === 'minimax-coding' || $provider === 'minimax-coding-intl') {
                $body['thinking'] = ['type' => 'disabled'];
            }
            return $body;
        }

        // OpenAI-compatible protocol.
        $body = [
            'model'      => $model,
            'messages'   => $messages,
            'max_tokens' => $resolved_max_tokens,
        ];
        if (isset($cfg['extraBody']) && is_array($cfg['extraBody']) && $cfg['extraBody'] !== []) {
            $body = array_merge($body, $cfg['extraBody']);
        }
        if ($json_mode && !preg_match('/^o1(?:-|$)/i', $model)) {
            $body['response_format'] = ['type' => 'json_object'];
        }
        return $body;
    }

    /**
     * Model-aware request tuning (maxTokens / extraBody) from the generated
     * table: provider-level defaults, replaced per model by modelOverrides.
     * The per-model layer exists because a flat provider-level extraBody is
     * the wrong granularity for 2026 hybrid catalogs — kimi-k2.6 wants
     * {"thinking":{"type":"disabled"}} but kimi-k2.7-code REJECTS it (400)
     * and kimi-k3 has no off switch, and the token-plan entries carry
     * third-party models that must not receive Qwen's enable_thinking. An
     * override value of null strips the inherited field for that model.
     *
     * Mirrors resolveRequestCfg() in the desktop core (坑61 single source).
     *
     * @param string $provider
     * @param string $model
     * @return array{maxTokens?: int, extraBody?: array}
     */
    private static function request_cfg(string $provider, string $model): array {
        $cfg  = self::provider_table()[$provider] ?? [];
        $ov   = $cfg['modelOverrides'][$model] ?? [];
        $mt   = array_key_exists('maxTokens', $ov) ? $ov['maxTokens'] : ($cfg['maxTokens'] ?? null);
        $eb   = array_key_exists('extraBody', $ov) ? $ov['extraBody'] : ($cfg['extraBody'] ?? null);
        $out  = [];
        if (is_int($mt) && $mt > 0) {
            $out['maxTokens'] = $mt;
        }
        if (is_array($eb) && $eb !== []) {
            $out['extraBody'] = $eb;
        }
        return $out;
    }

    /**
     * Map common model aliases to their canonical API names and provide a
     * per-provider default when no model is supplied.
     *
     * Aliases let users type "sonnet" / "haiku" / "opus" or an old
     * versioned name; we rewrite to the canonical slug the provider expects.
     *
     * The table lives in provider-config.php (generated by
     * scripts/gen-provider-config.mjs from packages/core/src/providers.json —
     * the SAME source of truth the TypeScript providers import). The old
     * hardcoded switch drifted from the desktop app's defaults twice before
     * being consolidated; edit providers.json and run `pnpm gen:providers`,
     * never this method.
     *
     * @param string $provider
     * @param string $model
     * @return string
     */
    private static function resolve_model(string $provider, string $model): string {
        $model = trim($model);
        $lower = strtolower($model);

        // Single shared accessor (see provider_table()) — never the include
        // expression itself; two require_once sites in one request was the
        // 2.0.5 fatal.
        $config = self::provider_table();

        // Unknown provider → openai's defaults (same fallback the old switch's
        // `default:` arm provided).
        $defaults = $config[$provider] ?? $config['openai'];
        if ($model === '') {
            return $defaults['default'];
        }
        return $defaults['aliases'][$lower] ?? $model;
    }
}
