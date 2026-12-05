<?php
/**
 * One-time baseline: records that predate the connector get a change-log row,
 * so an initial pull (since=0) returns them.
 *
 * @package Pressdock
 */

// phpcs:disable WordPress.DB.DirectDatabaseQuery -- transaction statements on the connection.

namespace Pressdock\Sync;

use Pressdock\Contracts\EntityAdapter;
use Pressdock\Contracts\EnumerableAdapter;
use Pressdock\Store\Changes;
use Pressdock\Tracker;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Chunked and resumable. Progress lives in the pdock_baseline option (autoload off).
 */
final class Baseline {

	const OPTION = 'pdock_baseline';
	const CHUNK  = 200;

	/**
	 * Progress for every entity: array( entity => array( 'last' => int, 'done' => bool ) ).
	 *
	 * @return array
	 */
	public static function state() {
		$state = get_option( self::OPTION, array() );
		return is_array( $state ) ? $state : array();
	}

	/**
	 * Whether the baseline of an entity is finished (or not needed).
	 *
	 * @param EntityAdapter $adapter Adapter.
	 * @return bool
	 */
	public static function is_complete( EntityAdapter $adapter ) {
		if ( ! $adapter instanceof EnumerableAdapter ) {
			return true;
		}
		$state = self::state();
		return ! empty( $state[ $adapter->key() ]['done'] );
	}

	/**
	 * Advance the baseline for an entity within a time budget.
	 *
	 * @param EntityAdapter $adapter Adapter.
	 * @param int           $seconds Time budget.
	 * @return bool True when the baseline is complete.
	 */
	public static function advance( EntityAdapter $adapter, $seconds = 10 ) {
		global $wpdb;
		if ( self::is_complete( $adapter ) ) {
			return true;
		}
		$key  = $adapter->key();
		$lock = 'pdock_bl_' . $key;
		if ( get_transient( $lock ) ) {
			return false;
		}
		set_transient( $lock, 1, MINUTE_IN_SECONDS );

		$state = self::state();
		$last  = isset( $state[ $key ]['last'] ) ? (int) $state[ $key ]['last'] : 0;
		$end   = microtime( true ) + $seconds;
		$done  = false;

		while ( microtime( true ) < $end ) {
			$ids = $adapter->ids_after( $last, self::CHUNK );
			if ( array() === $ids ) {
				$done = true;
				break;
			}
			// One commit per chunk instead of three per record: on a 100k-record site, disk flushes were most of the time.
			$tx = self::begin();
			foreach ( $ids as $id ) {
				// Records that already have a change row keep it (no duplicate, no revision bump); only older ones get a first change row.
				if ( ! Changes::has( $key, $id ) ) {
					Tracker::touch( $key, $id, 'upsert', 'other' );
				}
				$last = $id;
			}
			if ( $tx ) {
				$wpdb->query( 'COMMIT' );
			}
		}

		$state[ $key ] = array(
			'last' => $last,
			'done' => $done,
		);
		update_option( self::OPTION, $state, false );
		delete_transient( $lock );

		return $done;
	}

	/**
	 * Start a transaction when the connection is in autocommit mode (MySQL/MariaDB). Inside a transaction someone
	 * else opened (autocommit off), or on another database, nothing is done.
	 *
	 * @return bool Whether a transaction was started.
	 */
	private static function begin() {
		global $wpdb;
		if ( defined( 'DB_ENGINE' ) && 'sqlite' === DB_ENGINE ) {
			return false;
		}
		if ( '1' !== (string) $wpdb->get_var( 'SELECT @@autocommit' ) ) {
			return false;
		}
		return false !== $wpdb->query( 'START TRANSACTION' );
	}
}
