<?php
// SPDX-License-Identifier: GPL-2.0-or-later

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Admin settings page: provider, model, optional global API key, role permissions, cost.
 */
class BricksLikeme_Admin_Settings {

    /**
     * Register the admin menu page under Settings.
     */
    public static function register_menu(): void {
        add_options_page(
            __('Bricks Likeme', 'bricks-likeme'),
            __('Bricks Likeme', 'bricks-likeme'),
            'manage_options',
            'brickslikeme',
            [__CLASS__, 'render_page']
        );
    }

    /**
     * "Settings" quick link on the plugin's row in the Plugins screen (next
     * to Deactivate) — same convention as other plugins, so admins don't have
     * to hunt for the page under the left Settings menu.
     */
    public static function plugin_action_links(array $links): array {
        $url = admin_url('options-general.php?page=brickslikeme');
        array_unshift($links, '<a href="' . esc_url($url) . '">' . esc_html__('Settings', 'bricks-likeme') . '</a>');
        return $links;
    }

    /**
     * Render the settings form and handle submission.
     */
    public static function render_page(): void {
        if (isset($_POST['brickslikeme_save']) && current_user_can('manage_options')) {
            check_admin_referer('brickslikeme_settings');
            $errors = self::save_settings();
            if ($errors) {
                foreach ($errors as $err) {
                    echo '<div class="notice notice-error is-dismissible"><p>' . esc_html($err) . '</p></div>';
                }
            } else {
                echo '<div class="notice notice-success is-dismissible"><p>' . esc_html__('Settings saved.', 'bricks-likeme') . '</p></div>';
            }
        }

        $provider = self::migrate_provider_id(get_option('brickslikeme_provider', 'openai'));
        $model = get_option('brickslikeme_model', '');
        if ($model === '') {
            $model = BricksLikeme_Assets::default_model_for_provider($provider);
        }
        $global_key = get_option('brickslikeme_global_api_key', '');
        // 2.0.5.2: the separate "Use Global Key" checkbox is gone — a stored
        // key IS the intent to share it. The option row is deleted on save;
        // stale copies from older builds are ignored everywhere on read.
        delete_option('brickslikeme_global_key_enabled');
        // 2.0.5.3: the Connection/Mode setting is gone too — the editor panel
        // ALWAYS talks to the REST proxy (Bricks editor CSP blocks direct
        // browser calls), so a "browser-direct" option could never take
        // effect. Stale copies from older builds are deleted and ignored.
        delete_option('brickslikeme_connection_mode');
        $roles = get_option('brickslikeme_roles', ['administrator' => true]);
        // 2.0.5.9: the cost display is gone (provider prices change too often
        // for a static price table to be meaningful). The badge toggle and the
        // monthly-budget field went with it; stale option rows from older
        // builds are scrubbed and never read again.
        delete_option('brickslikeme_show_cost');
        delete_option('brickslikeme_monthly_budget');
        $usage_total = get_option('brickslikeme_usage_total', '0');
        $usage_month_total = get_option('brickslikeme_usage_month_total', '0');
        $usage_month = get_option('brickslikeme_usage_month', gmdate('Y-m'));
        // Intentionally NOT read into the value attribute: the token field is
        // always rendered empty and only saved when the admin pastes a new one.
        $github_token_set = get_option('brickslikeme_github_token', '') !== '';

        $wp_roles = wp_roles()->roles;

        // AUTH_KEY rotation detector: if an API key is stored but decrypt()
        // returns an empty string, the site's AUTH_KEY (wp_salt('auth')) has
        // almost certainly changed since the key was encrypted — common after
        // a server migration or wp-config.php regeneration. The stored
        // ciphertext is unrecoverable; warn the admin so they can re-enter it.
        $stored_key = get_option('brickslikeme_global_api_key', '');
        $auth_key_drift = false;
        if ($stored_key !== '') {
            $decrypted_test = self::decrypt($stored_key);
            if ($decrypted_test === '') {
                $auth_key_drift = true;
            }
        }
        ?>
        <div class="wrap">
            <h1><?php echo esc_html(get_admin_page_title()); ?></h1>
            <?php if ($auth_key_drift): ?>
                <div class="notice notice-error">
                    <p><?php esc_html_e('⚠️ The stored API key cannot be decrypted. This usually means wp-config.php AUTH_KEY has changed (e.g. after a server migration). Please re-enter the key below — the old ciphertext is unrecoverable.', 'bricks-likeme'); ?></p>
                </div>
            <?php endif; ?>
            <form method="post" action="">
                <?php wp_nonce_field('brickslikeme_settings'); ?>
                <input type="hidden" name="brickslikeme_save" value="1" />

                <h2 class="title"><?php esc_html_e('AI Provider', 'bricks-likeme'); ?></h2>
                <table class="form-table" role="presentation">
                    <tr>
                        <th scope="row"><label for="provider"><?php esc_html_e('Provider', 'bricks-likeme'); ?></label></th>
                        <td>
                            <select name="provider" id="provider">
                                <?php foreach (self::provider_ids() as $pid): ?>
                                    <option value="<?php echo esc_attr($pid); ?>" <?php selected($provider, $pid); ?>><?php echo esc_html(self::provider_label($pid)); ?></option>
                                <?php endforeach; ?>
                            </select>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row"><label for="global_api_key"><?php esc_html_e('Global API Key (optional)', 'bricks-likeme'); ?></label></th>
                        <td>
                            <input name="global_api_key" type="password" id="global_api_key" value="" class="regular-text" placeholder="<?php echo $global_key ? '•••••••• (encrypted, leave blank to keep)' : 'sk-...'; ?>" />
                            <p class="description"><?php esc_html_e('If set, shared with all roles that have access. Encrypted at rest. Leave blank to keep using your own key in the panel.', 'bricks-likeme'); ?></p>
                        </td>
                    </tr>
                    <tr>
                        <th scope="row"><label for="model"><?php esc_html_e('Default Model', 'bricks-likeme'); ?></label></th>
                        <td>
                            <input name="model" type="text" id="model" value="<?php echo esc_attr($model); ?>" class="regular-text" style="min-width:240px;" />
                            <button type="button" class="button" id="brickslikeme-fetch-models" style="margin-left:8px;"><?php esc_html_e('⟳ Fetch models', 'bricks-likeme'); ?></button>
                            <div id="brickslikeme-model-picker" style="display:none;margin-top:8px;max-width:360px;">
                                <input type="text" id="brickslikeme-model-search" class="regular-text" autocomplete="off" placeholder="<?php esc_attr_e('Search models…', 'bricks-likeme'); ?>" style="width:100%;margin-bottom:6px;box-sizing:border-box;" />
                                <select id="brickslikeme-model-list" size="10" style="width:100%;"></select>
                            </div>
                            <p class="description" id="brickslikeme-model-msg"><?php esc_html_e('built-in list shown — paste the API key above to sync the provider’s official models.', 'bricks-likeme'); ?></p>
                        </td>
                    </tr>
                </table>
                <?php
                // A Save button directly under this section — the page's only
                // other one sits at the very bottom, past Permissions / Usage,
                // which reads as "AI Provider has no save".
                submit_button(__('Save Changes', 'bricks-likeme'));
                ?>

                <h2 class="title"><?php esc_html_e('Permissions', 'bricks-likeme'); ?></h2>
                <table class="form-table" role="presentation">
                    <tr>
                        <th scope="row"><?php esc_html_e('Who can use in editor', 'bricks-likeme'); ?></th>
                        <td>
                            <?php foreach ($wp_roles as $role_id => $role_data) : ?>
                                <label>
                                    <input type="checkbox" name="roles[<?php echo esc_attr($role_id); ?>]" value="1" <?php checked(!empty($roles[$role_id])); ?> />
                                    <?php echo esc_html(translate_user_role($role_data['name'])); ?>
                                </label><br>
                            <?php endforeach; ?>
                        </td>
                    </tr>
                </table>

                <h2 class="title"><?php esc_html_e('Usage', 'bricks-likeme'); ?></h2>
                <table class="form-table" role="presentation">
                    <tr>
                        <th scope="row"><?php esc_html_e('Total API calls', 'bricks-likeme'); ?></th>
                        <td><code><?php echo esc_html(number_format_i18n((int) $usage_total)); ?></code></td>
                    </tr>
                    <tr>
                        <th scope="row"><?php esc_html_e('This month API calls', 'bricks-likeme'); ?></th>
                        <td><code><?php echo esc_html(number_format_i18n((int) $usage_month_total)); ?></code> (<?php echo esc_html($usage_month); ?>)</td>
                    </tr>
                </table>

                <?php if (!BRICKS_LIKEME_LITE) : ?>
                <h2 class="title"><?php esc_html_e('Advanced', 'bricks-likeme'); ?></h2>
                <table class="form-table" role="presentation">
                    <tr>
                        <th scope="row"><label for="github_token"><?php esc_html_e('GitHub Token (optional)', 'bricks-likeme'); ?></label></th>
                        <td>
                            <input name="github_token" type="password" id="github_token" value="" class="regular-text" autocomplete="off" placeholder="<?php echo $github_token_set ? esc_attr__('&bull;&bull;&bull; token saved &bull;&bull;&bull;', 'bricks-likeme') : 'ghp_...'; ?>" />
                            <p class="description"><?php esc_html_e('Optional. Lifts GitHub API rate limit from 60/hour to 5,000/hour for plugin update checks. Leave blank to keep using the public limit. Token is sent only to api.github.com.', 'bricks-likeme'); ?></p>
                        </td>
                    </tr>
                </table>
                <?php endif; ?>

                <?php submit_button(__('Save Changes', 'bricks-likeme')); ?>
            </form>
            <?php
            // Model picker bootstrap: mirrors the editor modal's picker — the
            // model list auto-fetches when the key is pasted (field blur) or
            // the provider switches, with the ⟳ button kept for a loud retry.
            // Built server-side so default model IDs come from the single
            // source of truth (BricksLikeme_Assets::default_model_for_provider)
            // instead of a second hardcoded copy drifting out of sync.
            $picker_defaults = [];
            $picker_builtin = [];
            foreach (self::provider_ids() as $pid) {
                $picker_defaults[$pid] = BricksLikeme_Assets::default_model_for_provider($pid);
                $picker_builtin[$pid] = BricksLikeme_Assets::builtin_models_for_provider($pid);
            }
            $picker_config = [
                'endpoint'    => esc_url_raw(rest_url('brickslikeme/v1/models')),
                'nonce'       => wp_create_nonce('wp_rest'),
                'hasSavedKey' => ($global_key !== ''),
                'defaults'    => $picker_defaults,
                'builtin'     => $picker_builtin,
                'i18n'     => [
                    'fetching' => __('Fetching models…', 'bricks-likeme'),
                    'loaded'   => __('models loaded — pick one below.', 'bricks-likeme'),
                    'error'    => __('Fetch failed:', 'bricks-likeme'),
                    'needKey'  => __('Paste the API key above to load the model list.', 'bricks-likeme'),
                    'empty'    => __('Provider returned an empty model list.', 'bricks-likeme'),
                    'noMatch'  => __('No models match your search.', 'bricks-likeme'),
                    'default'  => __('default', 'bricks-likeme'),
                    'live'     => __('live', 'bricks-likeme'),
                    'builtinHint' => __('built-in list shown — paste the API key above to sync the provider’s official models.', 'bricks-likeme'),
                    'builtinAfterError' => __('— showing the built-in list below.', 'bricks-likeme'),
                ],
            ];
            ?>
            <script>
            window.BL_PICKER = <?php echo wp_json_encode($picker_config); ?>;
            (function () {
              var cfg = window.BL_PICKER;
              if (!cfg) return;
              var keyInput = document.getElementById('global_api_key');
              var providerSel = document.getElementById('provider');
              var modelInput = document.getElementById('model');
              var fetchBtn = document.getElementById('brickslikeme-fetch-models');
              var picker = document.getElementById('brickslikeme-model-picker');
              var search = document.getElementById('brickslikeme-model-search');
              var list = document.getElementById('brickslikeme-model-list');
              var msg = document.getElementById('brickslikeme-model-msg');
              if (!keyInput || !providerSel || !modelInput || !fetchBtn || !picker || !search || !list || !msg) return;

              var models = [];
              var liveSet = {};
              var busy = false;
              // Whether the CURRENT in-flight fetch should report errors.
              // Auto-fetches start silent; an explicit ⟳ click while one is
              // already running upgrades it to loud — previously the click was
              // swallowed by the busy guard and a silent failure left the
              // message stuck on "Fetching models…" with no list at all.
              var loud = false;
              var liveLoaded = false;
              var btnLabel = fetchBtn.textContent;

              function setMsg(text, isError) {
                msg.textContent = text;
                msg.style.color = isError ? '#d63638' : '';
              }

              function builtinFor(pid) {
                return (cfg.builtin && cfg.builtin[pid]) || [];
              }

              // Merge the live /models result over the built-in catalog:
              // deduplicate case-insensitively (preferring live API casing when
              // both built-in and live contain the same ID ignoring case), sort,
              // default pinned first. The catalog is a floor, not a ceiling.
              function mergeModels(pid, liveIds) {
                var byLower = {};
                var order = [];
                (liveIds || []).forEach(function (m) {
                  var s = String(m || '').trim();
                  if (!s) return;
                  var k = s.toLowerCase();
                  if (!byLower[k]) { byLower[k] = s; order.push(k); }
                });
                builtinFor(pid).forEach(function (m) {
                  var s = String(m || '').trim();
                  if (!s) return;
                  var k = s.toLowerCase();
                  if (!byLower[k]) { byLower[k] = s; order.push(k); }
                });
                var merged = order.map(function (k) { return byLower[k]; });
                merged.sort(function (a, b) { return a.localeCompare(b, undefined, { sensitivity: 'base' }); });
                var def = cfg.defaults[pid] || '';
                var defLower = def.toLowerCase();
                if (defLower && byLower[defLower]) {
                  var canonicalDef = byLower[defLower];
                  merged = [canonicalDef].concat(merged.filter(function (m) { return m.toLowerCase() !== defLower; }));
                }
                return merged;
              }

              // Show the built-in catalog right away — the picker greets the
              // admin with a full list before any key exists (dsh-style).
              function showBuiltin(pid) {
                liveSet = {};
                models = mergeModels(pid, []);
                liveLoaded = false;
                if (!models.length) { picker.style.display = 'none'; return; }
                search.value = '';
                render();
                picker.style.display = 'block';
                setMsg(models.length + ' ' + cfg.i18n.builtinHint, false);
              }

              function render() {
                var q = search.value.trim().toLowerCase();
                var defLower = (cfg.defaults[providerSel.value] || '').toLowerCase();
                var current = modelInput.value.trim();
                list.innerHTML = '';
                var shown = 0;
                for (var i = 0; i < models.length; i++) {
                  var m = models[i];
                  if (q && m.toLowerCase().indexOf(q) === -1) continue;
                  var opt = document.createElement('option');
                  opt.value = m;
                  var tags = [];
                  if (defLower && m.toLowerCase() === defLower) tags.push(cfg.i18n.default);
                  if (liveSet[m.toLowerCase()]) tags.push(cfg.i18n.live);
                  opt.textContent = m + (tags.length ? ' (' + tags.join(', ') + ')' : '');
                  if (m === current) opt.selected = true;
                  list.appendChild(opt);
                  shown++;
                }
                if (!shown) {
                  var none = document.createElement('option');
                  none.disabled = true;
                  none.textContent = cfg.i18n.noMatch;
                  list.appendChild(none);
                }
              }

              function finish() {
                busy = false;
                fetchBtn.textContent = btnLabel;
              }

              function fetchModels(silent) {
                var key = keyInput.value.trim();
                var provider = providerSel.value;
                if (busy) {
                  // Upgrade the running silent fetch instead of dropping the
                  // click on the floor.
                  if (!silent) loud = true;
                  return;
                }
                if (!key && !cfg.hasSavedKey) {
                  if (!silent) setMsg(cfg.i18n.needKey, true);
                  return;
                }
                busy = true;
                loud = !silent;
                fetchBtn.textContent = cfg.i18n.fetching;
                setMsg(cfg.i18n.fetching, false);
                fetch(cfg.endpoint, {
                  method: 'POST',
                  credentials: 'same-origin',
                  headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
                  body: JSON.stringify({ provider: provider, apiKey: key })
                }).then(function (r) {
                  return r.json().catch(function () { return null; }).then(function (d) {
                    return { ok: r.ok, status: r.status, data: d };
                  });
                }).then(function (res) {
                  finish();
                  if (!res.ok || !res.data || !res.data.ok || !Array.isArray(res.data.models) || !res.data.models.length) {
                    var err = cfg.i18n.empty;
                    if (!res.ok || !res.data || !res.data.ok) {
                      err = (res.data && res.data.error) ? res.data.error : 'HTTP ' + res.status;
                    }
                    // A failed sync never blanks the picker — the built-in
                    // catalog stays up so there is always something to pick.
                    if (loud) {
                      setMsg(cfg.i18n.error + ' ' + err + ' ' + (models.length ? cfg.i18n.builtinAfterError : ''), true);
                    } else {
                      setMsg(models.length + ' ' + cfg.i18n.builtinHint, false);
                    }
                    return;
                  }
                  liveLoaded = true;
                  liveSet = {};
                  res.data.models.forEach(function (m) {
                    var s = String(m || '').trim();
                    if (s) liveSet[s.toLowerCase()] = 1;
                  });
                  models = mergeModels(provider, res.data.models);
                  search.value = '';
                  render();
                  picker.style.display = 'block';
                  setMsg(models.length + ' ' + cfg.i18n.loaded, false);
                }).catch(function () {
                  finish();
                  if (loud) setMsg(cfg.i18n.error, true);
                  else setMsg(models.length + ' ' + cfg.i18n.builtinHint, false);
                });
              }

              // Auto-fetch, same as the editor modal: key pasted + focus
              // leaves the field, or provider switched while a key is
              // present. Silent — errors only surface on an explicit ⟳ click
              // (or its upgrade of a running silent fetch).
              keyInput.addEventListener('blur', function () {
                if (keyInput.value.trim() && !liveLoaded) fetchModels(true);
              });
              providerSel.addEventListener('change', function () {
                showBuiltin(providerSel.value);
                if (keyInput.value.trim() || cfg.hasSavedKey) fetchModels(true);
              });
              fetchBtn.addEventListener('click', function () { fetchModels(false); });
              search.addEventListener('input', render);
              list.addEventListener('change', function () {
                var opt = list.options[list.selectedIndex];
                if (opt && !opt.disabled) modelInput.value = opt.value;
              });

              showBuiltin(providerSel.value);
              if (cfg.hasSavedKey) fetchModels(true);
            })();
            </script>
        </div>
        <?php
    }

    /**
     * Save posted settings (called within render_page after nonce check).
     *
     * @return string[] List of error messages (empty on full success).
     */
    /**
     * All known provider ids, derived from the generated provider-config.php
     * (source: packages/core/src/providers.json). Adding a provider there
     * makes it appear in the settings dropdown, the picker bootstrap and the
     * save whitelist in one go — no per-site literal lists to drift.
     *
     * @return string[]
     */
    private static function provider_ids(): array {
        // Value from the function, never the include expression — a second
        // include of a returning file in the same request evaluates to
        // `true` (the 2.0.5 fatal; see provider_table() in class-rest-proxy.php).
        require_once __DIR__ . '/provider-config.php';
        return array_keys(brickslikeme_provider_config());
    }

    /**
     * Human label for a provider id — from the generated provider-config.php
     * table (the `label` field of providers.json), so PHP admin UI, the TS
     * pickers and the docs all show the same name. Unknown ids fall back to
     * a capitalized id.
     *
     * @param string $pid
     * @return string
     */
    private static function provider_label(string $pid): string {
        require_once __DIR__ . '/provider-config.php';
        $config = brickslikeme_provider_config();
        $label = $config[$pid]['label'] ?? '';
        return is_string($label) && $label !== '' ? $label : ucfirst($pid);
    }

    /**
     * Map retired provider ids to current ones ('moonshot' → 'moonshotai-cn'
     * in 2.0.5) on BOTH read and save, so an option stored by an older build
     * keeps routing instead of being reset to openai by the whitelist.
     * Canonical map lives in BricksLikeme_REST_Proxy::migrate_provider().
     *
     * @param string $pid
     * @return string
     */
    private static function migrate_provider_id(string $pid): string {
        return BricksLikeme_REST_Proxy::migrate_provider($pid);
    }

    private static function save_settings(): array {
        $errors = [];

        // Provider validation: only accept known values. A crafted POST with
        // an unknown provider would otherwise be stored verbatim and later
        // leak into endpoint_for() / headers_for() switch statements, which
        // fall through to the OpenAI branch — silently overwriting the user's
        // intended provider. Whitelist derived from the generated
        // provider-config.php (providers.json = single source of truth).
        $valid_providers = self::provider_ids();
        $provider = isset($_POST['provider']) ? sanitize_text_field(wp_unslash($_POST['provider'])) : 'openai';
        $provider = self::migrate_provider_id($provider);
        if (!in_array($provider, $valid_providers, true)) {
            $provider = 'openai';
        }
        update_option('brickslikeme_provider', $provider);

        update_option('brickslikeme_model', sanitize_text_field(wp_unslash($_POST['model'] ?? '')));
        update_option('brickslikeme_settings_updated_at', time());

        // wp_unslash: WP magic-quotes incoming POST, so without it a model id
        // or key containing a quote was stored with backslashes forever.
        $key = isset($_POST['global_api_key']) ? sanitize_text_field(wp_unslash($_POST['global_api_key'])) : '';
        if ($key) {
            // User entered a new key — encrypt and save
            $encrypted = self::encrypt($key);
            if ($encrypted === '') {
                $errors[] = __('Could not encrypt API key: AUTH_KEY missing or openssl extension failed. Key was NOT saved.', 'bricks-likeme');
            } else {
                update_option('brickslikeme_global_api_key', $encrypted);
            }
        }
        // If $key is empty, KEEP the existing encrypted key (don't clear it).
        // This fixes the P0 bug where saving other settings would wipe the API key.

        // 2.0.5.2: global_key_enabled retired (checkbox removed — stored key
        // = shared). delete_option is idempotent; run once more here in case
        // the page was rendered before the read-site cleanup above existed.
        delete_option('brickslikeme_global_key_enabled');
        // 2.0.5.3: connection_mode retired with the Connection section (see
        // the read-site note above) — scrub the stale option, never save it.
        delete_option('brickslikeme_connection_mode');
        // 2.0.5.9: show_cost / monthly_budget retired with the cost display
        // (see the read-site note above) — scrub, never save.
        delete_option('brickslikeme_show_cost');
        delete_option('brickslikeme_monthly_budget');

        // Save role permissions — iterate ALL WP roles dynamically, not a
        // hardcoded subset. Sites that add custom roles (e.g. 'shop_manager'
        // via WooCommerce, 'client_admin' via a multisite plugin) were
        // silently dropped on save with the old 4-role whitelist, even though
        // the HTML form rendered their checkbox. Iterating wp_roles()->roles
        // guarantees every role shown in the UI is persisted when checked.
        $roles_in = isset($_POST['roles']) && is_array($_POST['roles']) ? wp_unslash($_POST['roles']) : [];
        $wp_roles_obj = wp_roles();
        $all_role_ids = array_keys($wp_roles_obj->roles);
        $roles_out = [];
        foreach ($all_role_ids as $role_id) {
            $roles_out[$role_id] = !empty($roles_in[$role_id]);
        }
        update_option('brickslikeme_roles', $roles_out);

        // Optional GitHub token. Field is always empty in HTML — only save
        // when the admin actually types/pastes a new token. An empty submit
        // preserves the previously stored value.
        // 1.0.12 (review P2): stored AES-encrypted like the global API key
        // (same AUTH_KEY-derived cipher). Before this the PAT sat in
        // wp_options as plaintext while the AI key got encryption — a DB
        // dump handed over the one credential that can read the private
        // release repo. Updater reads it back via decrypt() with a legacy
        // plaintext fallback.
        if (isset($_POST['github_token']) && is_string($_POST['github_token'])) {
            $token = trim(sanitize_text_field(wp_unslash($_POST['github_token'])));
            if ($token !== '') {
                $enc = self::encrypt($token);
                if ($enc === '') {
                    $errors[] = __('Could not encrypt the GitHub token: AUTH_KEY missing or openssl extension failed. Token was NOT saved.', 'bricks-likeme');
                } else {
                    update_option('brickslikeme_github_token', $enc);
                }
            }
        }

        return $errors;
    }

    /**
     * AES-256-CBC encrypt using the wp_salt('auth')-derived key.
     *
     * Returns an empty string on failure (no AUTH_KEY, openssl missing, or
     * openssl_encrypt returned false). Callers MUST check for '' and refuse
     * to store the plaintext — never silently fall back to base64.
     *
     * @param string $plain
     * @return string  Encrypted+base64 payload, or '' on failure.
     */
    public static function encrypt(string $plain): string {
        if ($plain === '') {
            return '';
        }
        if (!defined('AUTH_KEY') || AUTH_KEY === '' || !function_exists('openssl_encrypt')) {
            return '';
        }
        $key = hash('sha256', AUTH_KEY, true);
        $iv = openssl_random_pseudo_bytes(16);
        if ($iv === false) {
            return '';
        }
        $encrypted = openssl_encrypt($plain, 'aes-256-cbc', $key, OPENSSL_RAW_DATA, $iv);
        if ($encrypted === false) {
            return '';
        }
        return base64_encode($iv . $encrypted);
    }

    /**
     * Decrypt a value produced by encrypt().
     *
     * Returns '' on any failure (malformed input, missing AUTH_KEY, openssl
     * decryption error). Because encrypt() now refuses to produce a payload
     * when AUTH_KEY is absent, a stored '' simply means "no key configured".
     *
     * @param string $encoded
     * @return string
     */
    public static function decrypt(string $encoded): string {
        if ($encoded === '') {
            return '';
        }
        $raw = base64_decode($encoded, true);
        if ($raw === false || strlen($raw) < 16) {
            return '';
        }
        if (!defined('AUTH_KEY') || AUTH_KEY === '' || !function_exists('openssl_decrypt')) {
            return '';
        }
        $key = hash('sha256', AUTH_KEY, true);
        $iv = substr($raw, 0, 16);
        $cipher = substr($raw, 16);
        $decrypted = openssl_decrypt($cipher, 'aes-256-cbc', $key, OPENSSL_RAW_DATA, $iv);
        return $decrypted === false ? '' : $decrypted;
    }

    /**
     * Whether the current user can use the panel in the Bricks editor.
     *
     * @return bool
     */
    public static function user_can_use_plugin(): bool {
        if (!function_exists('wp_get_current_user')) {
            return false;
        }
        $user = wp_get_current_user();
        if (!$user || !$user->ID) {
            return false;
        }
        $roles = get_option('brickslikeme_roles', ['administrator' => true]);
        foreach ($user->roles as $role) {
            if (!empty($roles[$role])) {
                return true;
            }
        }
        return false;
    }
}
