<?php
// SPDX-License-Identifier: GPL-2.0-or-later

if (!defined('WP_UNINSTALL_PLUGIN')) {
    exit;
}

// 1.0.12 (review P2-7): free the server-side activation slot BEFORE the
// local record is deleted. Uninstall used to only drop the options — the
// license server kept counting this machine against max_activations
// forever, so a reinstall needed a manual support reset. deactivate() is
// fire-and-forget on the network side and deletes the record itself; the
// option deletes below are its belt-and-suspenders (and cover the case
// where the HTTP call fails). Lite builds ship without class-license.php.
if (file_exists(__DIR__ . '/includes/class-license.php')) {
    require_once __DIR__ . '/includes/class-license.php';
    if (class_exists('BricksLikeme_License')) {
        BricksLikeme_License::deactivate();
    }
}

delete_option('brickslikeme_provider');
delete_option('brickslikeme_model');
delete_option('brickslikeme_global_api_key');
delete_option('brickslikeme_global_key_enabled');
delete_option('brickslikeme_connection_mode');
delete_option('brickslikeme_roles');
delete_option('brickslikeme_show_cost');
delete_option('brickslikeme_monthly_budget');
delete_option('brickslikeme_usage_month');
delete_option('brickslikeme_usage_total');
delete_option('brickslikeme_settings');
delete_option('brickslikeme_github_token');
delete_option('brickslikeme_usage_month_total');
delete_option('brickslikeme_license'); // encrypted license record
delete_option('brickslikeme_license_verify_attempt'); // retry-backoff timestamp
$tpl_cache_key = get_option('brickslikeme_pro_tpl_cache_key', '');
if (is_string($tpl_cache_key) && $tpl_cache_key !== '') {
    delete_transient($tpl_cache_key);
}
delete_option('brickslikeme_pro_tpl_cache_key');
// Kill the daily verify cron — unschedule_cron() only removes the next
// occurrence, leaving later recurrences to fire (and error) forever.
wp_clear_scheduled_hook('brickslikeme_license_verify');
delete_transient('brickslikeme_update_info');
// Clean up any rate-limit and Pro template cache transients (prefixes match
// brickslikeme_rate_*, brickslikeme_rl_*, brickslikeme_pro_tpl_*).
global $wpdb;
$wpdb->query("DELETE FROM {$wpdb->options} WHERE option_name LIKE '\_transient\_brickslikeme\_%'");
$wpdb->query("DELETE FROM {$wpdb->options} WHERE option_name LIKE '\_transient\_timeout\_brickslikeme\_%'");
