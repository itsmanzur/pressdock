<?php
/**
 * WP-CLI commands.
 *
 * @package Pressdock
 */

namespace Pressdock;

use Pressdock\Dev\AdapterCheck;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Developer commands for adapter authors.
 */
final class Cli {

	/**
	 * Register the commands.
	 *
	 * @return void
	 */
	public static function register() {
		\WP_CLI::add_command( 'pressdock check-adapters', array( __CLASS__, 'check_adapters' ) );
	}

	/**
	 * Check registered adapters: keys, schema, capabilities, tables and post types.
	 *
	 * ## EXAMPLES
	 *
	 *     wp pressdock check-adapters
	 *
	 * @return void
	 */
	public static function check_adapters() {
		$problems = AdapterCheck::run();
		$count    = count( Registry::all( true ) );
		if ( array() === $problems ) {
			\WP_CLI::success( sprintf( '%d adapters, no problems found.', $count ) );
			return;
		}
		\WP_CLI\Utils\format_items( 'table', $problems, array( 'entity', 'level', 'message' ) );
		$errors = count( wp_list_filter( $problems, array( 'level' => 'error' ) ) );
		if ( $errors ) {
			\WP_CLI::error( sprintf( 'Errors: %d. Adapters checked: %d.', $errors, $count ) );
		}
		\WP_CLI::warning( sprintf( 'Warnings: %d, no errors. Adapters checked: %d.', count( $problems ), $count ) );
	}
}
