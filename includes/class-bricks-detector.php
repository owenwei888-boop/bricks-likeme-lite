<?php
// SPDX-License-Identifier: GPL-2.0-or-later

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Multi-fallback detector for Bricks theme/builder.
 */
class BricksLikeme_Bricks_Detector {

    /**
     * Check whether the Bricks theme is active.
     *
     * @return bool
     */
    public static function is_bricks_active(): bool {
        if (defined('BRICKS_VERSION')) {
            return true;
        }
        if (defined('BRICKS_PATH') || defined('BRICKS_URL') || defined('BRICKS_DB_PREFIX')) {
            return true;
        }
        if (class_exists('Bricks\\Theme') || class_exists('Bricks\\Elements')) {
            return true;
        }
        $template = get_template();
        if (strtolower($template) === 'bricks') {
            return true;
        }
        $template_dir = get_template_directory();
        if ($template_dir && stripos($template_dir, 'bricks') !== false) {
            return true;
        }
        $theme = wp_get_theme();
        $template_header = $theme->get('Template');
        if (!empty($template_header) && strtolower($template_header) === 'bricks') {
            return true;
        }
        if ($theme->parent()) {
            $parent = $theme->parent();
            $parent_folder = $parent->get_stylesheet();
            $parent_name = $parent->get('Name');
            if (strtolower($parent_folder) === 'bricks' || strtolower($parent_name) === 'bricks') {
                return true;
            }
        }
        return false;
    }

    /**
     * Check whether the current request is the Bricks editor.
     *
     * @return bool
     */
    public static function is_bricks_editor(): bool {
        if (function_exists('bricks_is_builder') && bricks_is_builder()) {
            return true;
        }
        if (isset($_GET['bricks'])) {
            $bricks_param = sanitize_text_field(wp_unslash($_GET['bricks']));
            if ($bricks_param === 'run') {
                return true;
            }
        }
        return false;
    }
}
