<?php
// SPDX-License-Identifier: GPL-2.0-or-later

if (!defined('ABSPATH')) {
    exit;
}

require_once BRICKS_LIKEME_PLUGIN_DIR . 'includes/class-bricks-detector.php';
require_once BRICKS_LIKEME_PLUGIN_DIR . 'includes/class-admin-settings.php';
require_once BRICKS_LIKEME_PLUGIN_DIR . 'includes/class-assets.php';
require_once BRICKS_LIKEME_PLUGIN_DIR . 'includes/class-rest-proxy.php';
// License system and the GitHub-release updater are Pro-build only — the lite
// build (WP.org) omits these files entirely, guarded by BRICKS_LIKEME_LITE so
// requires never fire (class-updater.php / class-license*.php are deleted
// from the lite zip by build-wp-plugin-lite.sh).
if (!BRICKS_LIKEME_LITE) {
    require_once BRICKS_LIKEME_PLUGIN_DIR . 'includes/class-license.php';
    require_once BRICKS_LIKEME_PLUGIN_DIR . 'includes/class-license-rest.php';
    require_once BRICKS_LIKEME_PLUGIN_DIR . 'includes/class-updater.php';
}

/**
 * Main plugin class (singleton).
 */
final class BricksLikeme_Plugin {

    /** @var self|null */
    private static $instance = null;

    /**
     * Get the singleton instance; instantiate on first call.
     *
     * @return self
     */
    public static function instance(): self {
        if (is_null(self::$instance)) {
            self::$instance = new self();
        }
        return self::$instance;
    }

    /**
     * Wire up WordPress hooks.
     */
    private function __construct() {
        add_action('admin_init', [$this, 'check_bricks_requirement']);
        add_action('wp_enqueue_scripts', [BricksLikeme_Assets::class, 'enqueue_editor_assets']);
        add_action('admin_menu', [BricksLikeme_Admin_Settings::class, 'register_menu']);
        // "Settings" quick link on the Plugins-screen row (next to Deactivate).
        add_filter('plugin_action_links_' . BRICKS_LIKEME_PLUGIN_BASENAME, [BricksLikeme_Admin_Settings::class, 'plugin_action_links']);
        add_action('rest_api_init', [BricksLikeme_REST_Proxy::class, 'register_routes']);
        if (!BRICKS_LIKEME_LITE) {
            add_action('rest_api_init', [BricksLikeme_License_Rest::class, 'register']);

            // License 24h verify cron — schedules on activate(), runs on daily cron tick.
            add_action('brickslikeme_license_verify', [BricksLikeme_License::class, 'verify_remote']);
        }

        // GitHub-release updater is Pro-build only. The lite build (WP.org)
        // must not self-check for updates: (a) WP.org rules forbid bypassing
        // the official directory update flow, and (b) PHP version_compare
        // treats '1.9.9-lite' as a PRE-RELEASE of '1.9.9', so lite installs
        // would be silently "upgraded" to the full Pro zip. The class file
        // itself is not shipped in lite (see the require guard above).
        if (is_admin() && !BRICKS_LIKEME_LITE) {
            new BricksLikeme_Updater();
        }
    }

    /**
     * Activation hook: bail out if Bricks is missing; otherwise seed defaults.
     */
    public static function activate(): void {
        if (!BricksLikeme_Bricks_Detector::is_bricks_active()) {
            deactivate_plugins(BRICKS_LIKEME_PLUGIN_BASENAME);
            wp_die(esc_html__('Bricks Likeme requires Bricks Builder to be installed and activated.', 'bricks-likeme'));
        }
        if (!get_option('brickslikeme_provider')) {
            update_option('brickslikeme_provider', 'openai');
            update_option('brickslikeme_model', BricksLikeme_Assets::default_model_for_provider('openai'));
            update_option('brickslikeme_roles', [
                'administrator' => true,
                'editor' => true,
                'author' => false,
                'contributor' => false,
            ]);
        }
        if (!BRICKS_LIKEME_LITE) {
            BricksLikeme_License::schedule_cron();
        }
    }

    /**
     * Deactivation hook: clear license cron but keep options (and license record)
     * so reactivation restores everything cleanly.
     */
    public static function deactivate(): void {
        if (!BRICKS_LIKEME_LITE) {
            BricksLikeme_License::unschedule_cron();
        }
    }

    /**
     * Admin init: schedule a missing-Bricks notice if needed.
     */
    public function check_bricks_requirement(): void {
        if (!BricksLikeme_Bricks_Detector::is_bricks_active()) {
            add_action('admin_notices', [$this, 'bricks_missing_notice']);
        }
    }

    /**
     * Render the admin notice shown when Bricks is not active.
     */
    public function bricks_missing_notice(): void {
        ?>
        <div class="notice notice-error">
            <p><?php esc_html_e('Bricks Likeme requires Bricks Builder to be installed and activated.', 'bricks-likeme'); ?></p>
        </div>
        <?php
    }
}
