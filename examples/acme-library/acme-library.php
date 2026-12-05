<?php
/**
 * Plugin Name: Acme Library (Pressdock example)
 * Description: Example plugin for the Pressdock adapter guide: books as a post type, loans in a custom table.
 * Version: 1.0.0
 * Requires PHP: 7.4
 * License: GPL-2.0-or-later
 *
 * Copy this folder to wp-content/plugins to try it. It works with or without Pressdock.
 *
 * @package AcmeLibrary
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The plugin's own data: a post type, a taxonomy and a table.
 *
 * @return void
 */
function acme_library_register_types() {
	register_post_type(
		'acme_book',
		array(
			'label'        => 'Books',
			'public'       => true,
			'show_in_rest' => true,
			'supports'     => array( 'title', 'editor', 'thumbnail' ),
		)
	);
	register_taxonomy(
		'acme_genre',
		'acme_book',
		array(
			'label'        => 'Genres',
			'show_in_rest' => true,
		)
	);
}
add_action( 'init', 'acme_library_register_types' );

/**
 * Create the loans table. Runs on activation.
 *
 * @return void
 */
function acme_library_install() {
	global $wpdb;
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	dbDelta(
		"CREATE TABLE {$wpdb->prefix}acme_loans (
			id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
			book_id bigint(20) unsigned NOT NULL DEFAULT 0,
			borrower varchar(120) NOT NULL DEFAULT '',
			due date DEFAULT NULL,
			returned tinyint(1) NOT NULL DEFAULT 0,
			PRIMARY KEY  (id),
			KEY book_id (book_id)
		) {$wpdb->get_charset_collate()};"
	);
}
register_activation_hook( __FILE__, 'acme_library_install' );

/**
 * How the plugin itself saves a loan (for example from its admin screen).
 *
 * Custom tables fire no WordPress hooks, so the plugin tells Pressdock about the change.
 *
 * @param array    $data Columns.
 * @param int|null $id   Loan id, null for a new loan.
 * @return int Loan id.
 */
function acme_library_save_loan( array $data, $id = null ) {
	global $wpdb;
	$table = $wpdb->prefix . 'acme_loans';
	if ( $id ) {
		$wpdb->update( $table, $data, array( 'id' => (int) $id ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
	} else {
		$wpdb->insert( $table, $data ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		$id = (int) $wpdb->insert_id;
	}
	acme_library_track( $id, 'upsert' );
	return (int) $id;
}

/**
 * Delete a loan from the plugin's own code.
 *
 * @param int $id Loan id.
 * @return void
 */
function acme_library_delete_loan( $id ) {
	global $wpdb;
	$wpdb->delete( $wpdb->prefix . 'acme_loans', array( 'id' => (int) $id ) ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery
	acme_library_track( $id, 'delete' );
}

/**
 * Report a change to Pressdock when it is active. Changes made by a sync are tracked already.
 *
 * @param int    $id     Loan id.
 * @param string $action upsert|delete.
 * @return void
 */
function acme_library_track( $id, $action ) {
	if ( class_exists( '\Pressdock\Tracker' ) && ! \Pressdock\Context::is_syncing() ) {
		\Pressdock\Tracker::touch( 'acme_loan', (int) $id, $action );
	}
}

/**
 * Register the adapters. The classes are loaded here, so nothing runs when Pressdock is inactive.
 *
 * @param array $adapters Registered adapters.
 * @return array
 */
function acme_library_register_adapters( $adapters ) {
	require_once __DIR__ . '/class-acme-book-adapter.php';
	require_once __DIR__ . '/class-acme-loan-adapter.php';
	$adapters[] = new Acme_Book_Adapter();
	$adapters[] = new Acme_Loan_Adapter();
	return $adapters;
}
add_filter( 'pdock_register_entities', 'acme_library_register_adapters' );
