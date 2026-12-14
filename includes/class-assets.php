<?php
// SPDX-License-Identifier: GPL-2.0-or-later

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Enqueue compiled editor panel assets (and optional admin scripts) into Bricks editor.
 */
class BricksLikeme_Assets {

    /**
     * Detect whether Automatic.css (ACSS 3.x / 4.x) is active on this site.
     */
    public static function is_acss_active(): bool {
        return class_exists('Automatic_CSS\\Plugin')
            || defined('ACSS_PLUGIN_FILE')
            || function_exists('acss_get_config');
    }

    /**
     * Enqueue the zero-specificity fluid design-system token layer on the
     * frontend and inside the Bricks builder iframe ONLY when ACSS is not
     * active (so ACSS sites use their own token definitions with zero conflict).
     */
    public static function enqueue_token_styles(): void {
        if (self::is_acss_active()) {
            return;
        }
        $tokens_path = BRICKS_LIKEME_PLUGIN_DIR . 'assets/css/bricks-likeme-tokens.css';
        if (!file_exists($tokens_path)) {
            return;
        }
        wp_enqueue_style(
            'brickslikeme-tokens',
            BRICKS_LIKEME_PLUGIN_URL . 'assets/css/bricks-likeme-tokens.css',
            [],
            BRICKS_LIKEME_VERSION
        );
    }

    /**
     * Enqueue the editor-panel JS/CSS into the Bricks editor iframe.
     */
    public static function enqueue_editor_assets(): void {
        // Load zero-specificity fluid token defaults on both frontend and
        // Bricks editor iframe whenever ACSS is not active.
        self::enqueue_token_styles();

        if (!BricksLikeme_Bricks_Detector::is_bricks_editor()) {
            return;
        }
        if (!BricksLikeme_Admin_Settings::user_can_use_plugin()) {
            return;
        }

        // Use versioned filenames to bypass WP Rocket's query-string stripping.
        // WP Rocket removes ?ver=X.Y.Z from asset URLs, causing browsers + Cloudflare
        // to serve stale cached files. Embedding the version IN the filename forces
        // a completely new URL that all cache layers must fetch fresh.
        $version_suffix = '.' . str_replace('.', '', BRICKS_LIKEME_VERSION);
        $css_path = BRICKS_LIKEME_PLUGIN_DIR . 'assets/css/editor-panel' . $version_suffix . '.css';
        $js_path = BRICKS_LIKEME_PLUGIN_DIR . 'assets/js/editor-panel' . $version_suffix . '.js';

        // Fall back to unversioned if versioned file doesn't exist (build script hasn't run)
        if (!file_exists($css_path)) {
            $css_path = BRICKS_LIKEME_PLUGIN_DIR . 'assets/css/editor-panel.css';
        }
        if (!file_exists($js_path)) {
            $js_path = BRICKS_LIKEME_PLUGIN_DIR . 'assets/js/editor-panel.js';
        }
        $css_url = BRICKS_LIKEME_PLUGIN_URL . 'assets/css/' . basename($css_path);
        $js_url = BRICKS_LIKEME_PLUGIN_URL . 'assets/js/' . basename($js_path);
        $react_path = BRICKS_LIKEME_PLUGIN_DIR . 'assets/js/vendor/react.production.min.js';
        $react_dom_path = BRICKS_LIKEME_PLUGIN_DIR . 'assets/js/vendor/react-dom.production.min.js';

        if (!file_exists($css_path) || !file_exists($js_path)) {
            return; // assets not built yet
        }

        // React vendor scripts (local, WP.org compliant).
        if (file_exists($react_path) && file_exists($react_dom_path)) {
            wp_enqueue_script(
                'brickslikeme-react',
                BRICKS_LIKEME_PLUGIN_URL . 'assets/js/vendor/react.production.min.js',
                [],
                BRICKS_LIKEME_REACT_VERSION,
                true
            );
            wp_enqueue_script(
                'brickslikeme-react-dom',
                BRICKS_LIKEME_PLUGIN_URL . 'assets/js/vendor/react-dom.production.min.js',
                ['brickslikeme-react'],
                BRICKS_LIKEME_REACT_VERSION,
                true
            );
            $editor_deps = ['brickslikeme-react', 'brickslikeme-react-dom'];
        } else {
            $editor_deps = [];
        }

        wp_enqueue_style(
            'brickslikeme-editor',
            $css_url,
            [],
            BRICKS_LIKEME_VERSION
        );

        wp_enqueue_script(
            'brickslikeme-editor',
            $js_url,
            $editor_deps,
            BRICKS_LIKEME_VERSION,
            true
        );

        // 2.0.5.3: the global API key is NEVER localized to the browser.
        // The old browser-direct mode shipped the decrypted global key in the
        // page HTML for every panel user — a pure leak surface, since the
        // panel has consumed zero of those fields for versions (it always
        // calls the REST proxy, with the user's own localStorage key or the
        // server-side key via get_api_key()). connection_mode is retired.

        // Resolve the default model per provider. Admin can override with a
        // saved option; if none, fall back to the canonical default for the
        // active provider so the React panel never boots with a mismatched
        // (e.g. "gpt-4o" + "deepseek") combination.
        $provider = BricksLikeme_REST_Proxy::migrate_provider(get_option('brickslikeme_provider', 'openai'));
        $saved_model = get_option('brickslikeme_model', '');
        $default_model = $saved_model !== ''
            ? $saved_model
            : self::default_model_for_provider($provider);

        // ALWAYS emit proxyUrl. The Bricks editor ALWAYS has CSP restrictions that
        // block direct browser-to-API calls. Without proxyUrl, the React panel
        // falls through to direct mode → CSP blocks fetch → Generate silently fails.
        $proxy_url = esc_url_raw(rest_url('brickslikeme/v1'));

        // License endpoints only exist in the Pro build. In the lite build the
        // panel's useLicense hook sees no URLs and treats everything as not-Pro.
        $license_config = BRICKS_LIKEME_LITE ? [] : [
            'licenseApiBase' => BricksLikeme_License::API_BASE,
            'licenseStateUrl'=> esc_url_raw(rest_url('brickslikeme/v1/license/state')),
            'licenseActivateUrl'   => esc_url_raw(rest_url('brickslikeme/v1/license/activate')),
            'licenseDeactivateUrl' => esc_url_raw(rest_url('brickslikeme/v1/license/deactivate')),
            'proTemplatesUrl'      => esc_url_raw(rest_url('brickslikeme/v1/pro/templates')),
        ];

        // Built-in model catalog per provider — the picker shows this full list
        // BEFORE any API key is entered (same UX as the reference tools), then
        // merges the live /models list on top once a key arrives. Provider ids
        // come from provider-config.php so a new provider in providers.json
        // shows up here without touching this loop.
        $builtin_models = [];
        foreach (array_keys(self::provider_defaults()) as $pid) {
            $builtin_models[$pid] = self::builtin_models_for_provider($pid);
        }

        wp_localize_script('brickslikeme-editor', 'bricksLikemeConfig', array_merge([
            'provider'          => $provider,
            'defaultProvider'   => $provider,
            'model'             => $default_model,
            'defaultModel'      => $default_model,
            'hasGlobalKey'      => get_option('brickslikeme_global_api_key', '') !== '',
            'canManageOptions'  => current_user_can('manage_options'),
            'settingsUpdatedAt' => (int) get_option('brickslikeme_settings_updated_at', 0),
            'acssDetected'      => self::is_acss_active(),
            'proxyUrl'          => $proxy_url,
            'nonce'          => wp_create_nonce('wp_rest'),
            'siteUrl'        => esc_url(home_url()),
            'version'        => BRICKS_LIKEME_VERSION,
            'builtinModels'  => $builtin_models,
            'i18n'           => [
                // Legacy flat keys kept for back-compat with older React bundles.
                'title'       => __('Bricks Likeme', 'bricks-likeme'),
                'generateBtn' => __('Generate', 'bricks-likeme'),
                'convertBtn'  => __('Convert', 'bricks-likeme'),
                'clearBtn'    => __('Clear', 'bricks-likeme'),
                // Namespaced keys consumed by lib/i18n.ts t().
                'panel.title'        => __('Bricks Likeme', 'bricks-likeme'),
                'panel.configure'    => __('Configure', 'bricks-likeme'),
                'panel.close'        => __('Close', 'bricks-likeme'),
                'nav.generate'       => __('Generate with Bricks Likeme', 'bricks-likeme'),
                'nav.import'         => __('Import HTML & CSS', 'bricks-likeme'),
                'nav.templates'      => __('Templates', 'bricks-likeme'),
                'footer.copyResult'  => __('Copy Result', 'bricks-likeme'),
                'footer.clear'       => __('Clear', 'bricks-likeme'),
                'footer.generate'    => __('Generate', 'bricks-likeme'),
                'footer.convert'     => __('Convert', 'bricks-likeme'),
                'ai.label'               => __('Describe what you want to create', 'bricks-likeme'),
                'ai.addReferenceImage'   => __('Add reference image (or drag & drop)', 'bricks-likeme'),
                'import.htmlLabel'   => __('HTML', 'bricks-likeme'),
                'import.cssLabel'    => __('CSS', 'bricks-likeme'),
                'import.jsLabel'     => __('JavaScript', 'bricks-likeme'),
                'gallery.searchPlaceholder' => __('Search templates…', 'bricks-likeme'),
                'gallery.searchLabel'       => __('Search templates', 'bricks-likeme'),
                'gallery.noTemplates'        => __('No templates match your search.', 'bricks-likeme'),
                'gallery.copy'        => __('Copy', 'bricks-likeme'),
                'gallery.copied'      => __('Copied!', 'bricks-likeme'),
                'apikey.provider' => __('Provider', 'bricks-likeme'),
                'apikey.model'    => __('Model', 'bricks-likeme'),
                'apikey.apiKey'   => __('API Key', 'bricks-likeme'),
                'apikey.save'     => __('Save', 'bricks-likeme'),
                // 1.0.35 review: these six keys were used by the panel but never
                // localized — they always rendered the English t() fallback and
                // were invisible to WP translation.
                'ai.acssToggle'      => __('Adapt to Automatic.css (ACSS)', 'bricks-likeme'),
                'ai.acssToggleHint'  => __('Checked: generated layouts use Automatic.css utility tokens (grid/flex/visibility/gap, plus spacing, font-size and section-rhythm tokens) instead of hand-written CSS values, materialized into inline Bricks settings so pages also work without ACSS. Unchecked: tokens stay on and only VALUES change — plain hex colors and px sizes replace var() references your site may not define.', 'bricks-likeme'),
                'ai.tickerLabel'     => __('Try:', 'bricks-likeme'),
                'footer.cancel'      => __('Cancel', 'bricks-likeme'),
                'import.comboHint'   => __('Paste HTML and CSS together — the CSS is what turns the structure into styled Bricks classes.', 'bricks-likeme'),
                'import.tickerLabel' => __('Try:', 'bricks-likeme'),
            ],
        ], $license_config));
    }

    /**
     * The generated provider table (defaults + aliases), shared with
     * resolve_model() in class-rest-proxy.php. providers.json is the source
     * of truth; this file never carries provider literals of its own.
     *
     * @return array<string, array{default: string, aliases: array<string, string>}>
     */
    private static function provider_defaults(): array {
        // Take the value from the function the file defines — never from the
        // include expression (a second include of a returning file in the
        // same request evaluates to `true`; see provider_table() in
        // class-rest-proxy.php for the 2.0.5 fatal this caused).
        require_once __DIR__ . '/provider-config.php';
        return brickslikeme_provider_config();
    }

    /**
     * Canonical default model slug for a given provider. Delegates to the
     * generated provider-config.php (from providers.json) — the same table
     * the TypeScript providers and the proxy's resolve_model() read, so the
     * three surfaces cannot drift.
     *
     * @param string $provider
     * @return string
     */
    public static function default_model_for_provider(string $provider): string {
        $config = self::provider_defaults();
        return $config[$provider]['default'] ?? $config['openai']['default'];
    }

    /**
     * Built-in model catalog per provider — shown in the pickers BEFORE any
     * API key is entered, so the list is never an empty box. Live /models
     * results merge on top (dedup) once a key is pasted, so the catalog is a
     * floor, not a ceiling.
     *
     * 2.0.5: the full dsh-aligned catalogs live in providers.json and reach
     * here through provider-config.php — no hand-maintained list to drift.
     * The desktop app reads the same catalogs through
     * provider-catalog.generated.ts.
     *
     * @param string $provider
     * @return string[]
     */
    public static function builtin_models_for_provider(string $provider): array {
        $config = self::provider_defaults();
        // Unknown provider → openai's catalog (same fallback the picker uses).
        $models = $config[$provider]['models'] ?? $config['openai']['models'] ?? [];
        return is_array($models) ? $models : [];
    }
}
