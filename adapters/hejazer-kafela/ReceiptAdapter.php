<?php
/**
 * Hejazer Kafela receipts (entity "kafela_receipt").
 *
 * Storage: custom table {prefix}pothik_receipts. Object id: the table's auto-increment id.
 * The free plugin has no receipt number and no counter; nothing here generates one.
 *
 * Older Kafela versions kept one receipt in the option "pothik_receipt" (object id 1), and so did this
 * adapter. adopt_table() moves what is left of that into the table, once per site.
 *
 * @package Pressdock
 */

// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQL.NotPrepared

namespace Pressdock\Adapters\Kafela;

use Pressdock\Adapters\AbstractTableAdapter;
use Pressdock\Contracts\RestorableAdapter;
use Pressdock\Store\Records;
use Pressdock\Store\Snapshots;
use Pressdock\Sync\Baseline;
use Pressdock\Tracker;
use WP_Error;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Mirrors ReceiptStore::handle_save() and handle_delete(): same limits, demo forced off, same hooks.
 */
final class ReceiptAdapter extends AbstractTableAdapter implements RestorableAdapter {

	/**
	 * Option of older Kafela versions: the single receipt as one array.
	 */
	const LEGACY_OPTION = 'pothik_receipt';

	/**
	 * Object id the single receipt had.
	 */
	const LEGACY_ID = 1;

	/**
	 * Set once the site's sync data has been moved to the table.
	 */
	const TABLE_FLAG = 'pdock_kafela_receipt_table';

	/**
	 * Arguments (label, group, enabled, can).
	 *
	 * @var array
	 */
	private $args;

	/**
	 * Constructor.
	 */
	public function __construct() {
		$this->args = Support::args(
			'kafela_receipt',
			array(
				'label'   => __( 'Receipts', 'pressdock' ),
				'group'   => __( 'Hejazer Kafela', 'pressdock' ),
				'enabled' => true,
			)
		);
	}

	/**
	 * Whether this adapter should be registered. A Kafela from before the receipts table
	 * has no receipts this adapter can read.
	 *
	 * @return bool
	 */
	public function enabled() {
		return ! empty( $this->args['enabled'] ) && method_exists( '\Pothik\ReceiptStore', 'table_name' );
	}

	/**
	 * {@inheritdoc}
	 */
	public function key() {
		return 'kafela_receipt';
	}

	/**
	 * {@inheritdoc}
	 */
	public function label() {
		return (string) $this->args['label'];
	}

	/**
	 * {@inheritdoc}
	 */
	public function group() {
		return (string) $this->args['group'];
	}

	/**
	 * {@inheritdoc}
	 */
	public function table() {
		return 'pothik_receipts';
	}

	/**
	 * Kafela's own permission model (Access::can).
	 *
	 * @param string $action read|create|update|delete.
	 * @return bool
	 */
	public function can( $action ) {
		return Support::can( 'receipt', $action, $this->args );
	}

	/**
	 * Field definitions. "column" names the table column; the default is the field name.
	 *
	 * @return array
	 */
	public function fields() {
		return array(
			'name'        => array(
				'type'       => 'string',
				'label'      => __( 'Paid by', 'pressdock' ),
				'max_length' => 80,
			),
			'amount'      => array(
				'type'        => 'string',
				'label'       => __( 'Amount received', 'pressdock' ),
				'max_length'  => 15,
				'description' => 'Plain digits (BDT), no thousands separators. Sent as a string like Kafela does.',
			),
			'channel'     => array(
				'type'    => 'enum',
				'label'   => __( 'Payment channel', 'pressdock' ),
				'options' => array( 'bkash', 'nagad', 'rocket', 'bank', 'cash' ),
			),
			'trx'         => array(
				'type'       => 'string',
				'label'      => __( 'Transaction ID', 'pressdock' ),
				'max_length' => 40,
			),
			'date'        => array(
				'type'        => 'string',
				'label'       => __( 'Date', 'pressdock' ),
				'column'      => 'pay_date',
				'max_length'  => 20,
				'description' => 'Kafela does not check the format; the admin screen writes Y-m-d.',
			),
			'note'        => array(
				'type'       => 'text',
				'label'      => __( 'Note', 'pressdock' ),
				'max_length' => 240,
			),
			'created_gmt' => array(
				'type'     => 'datetime',
				'label'    => __( 'Date (GMT)', 'pressdock' ),
				'readonly' => true,
			),
			'demo'        => array(
				'type'     => 'bool',
				'label'    => __( 'Demo', 'pressdock' ),
				'readonly' => true,
			),
		);
	}

	/**
	 * Canonical values: Bangla channel labels, and a number becomes its digit string.
	 *
	 * @param array    $data Raw data.
	 * @param int|null $id   Object id for updates.
	 * @return array
	 */
	public function normalize( array $data, $id = null ) {
		unset( $id );
		if ( isset( $data['channel'] ) && is_string( $data['channel'] ) ) {
			$data['channel'] = \Pothik\I18n::canonical( 'channel', sanitize_text_field( $data['channel'] ) );
		}
		if ( isset( $data['amount'] ) && is_int( $data['amount'] ) ) {
			$data['amount'] = (string) $data['amount'];
		}
		return $data;
	}

	/**
	 * Business rules.
	 *
	 * @param array    $data Clean data.
	 * @param int|null $id   Object id for updates.
	 * @return WP_Error|true
	 */
	public function validate( array $data, $id = null ) {
		unset( $id );
		// Kafela runs absint() on the amount: "40,000" would silently become 40. Refuse instead.
		if ( isset( $data['amount'] ) && 1 !== preg_match( '/^\d{1,15}$/', $data['amount'] ) ) {
			return new WP_Error( 'pdock_invalid_field', 'Field "amount" must be plain digits without commas or signs.', array( 'field' => 'amount' ) );
		}
		return true;
	}

	/**
	 * Full receipt in the shape handle_save() passes to ReceiptStore and to the saved hook.
	 *
	 * @param array $base Current receipt, or ReceiptStore::empty().
	 * @param array $data Clean, partial data. A null clears the field to its default.
	 * @return array
	 */
	private function merge( array $base, array $data ) {
		$empty = \Pothik\ReceiptStore::empty();
		$out   = array();
		foreach ( array( 'name', 'amount', 'channel', 'trx', 'date', 'note' ) as $name ) {
			$value        = array_key_exists( $name, $data ) ? $data[ $name ] : $base[ $name ];
			$out[ $name ] = (string) ( null === $value ? $empty[ $name ] : $value );
		}
		$out['amount'] = (string) absint( $out['amount'] );
		$out['demo']   = false;
		return $out;
	}

	/**
	 * {@inheritdoc}
	 *
	 * @throws \RuntimeException When the insert fails.
	 */
	public function create( array $data ) {
		$after = $this->merge( \Pothik\ReceiptStore::empty(), $data );
		$id    = (int) \Pothik\ReceiptStore::insert( $after );
		if ( $id < 1 ) {
			throw new \RuntimeException( 'Kafela could not save the receipt.' );
		}
		Support::fire( 'kafela_receipt', 'saved', array(), $after );
		return $id;
	}

	/**
	 * {@inheritdoc}
	 *
	 * @throws \RuntimeException When the row is missing or the update fails.
	 */
	public function update( $id, array $data ) {
		global $wpdb;
		$before = \Pothik\ReceiptStore::find( (int) $id );
		if ( null === $before ) {
			throw new \RuntimeException( 'Receipt not found.' );
		}
		$after = $this->merge( $before, $data );
		\Pothik\ReceiptStore::update( (int) $id, $after );
		if ( '' !== $wpdb->last_error ) { // ReceiptStore::update() returns nothing.
			throw new \RuntimeException( 'Database update failed.' );
		}
		Support::fire( 'kafela_receipt', 'saved', $before, $after );
	}

	/**
	 * {@inheritdoc}
	 *
	 * @throws \RuntimeException When the delete fails.
	 */
	public function delete( $id, $force ) {
		global $wpdb;
		unset( $force );
		$before = \Pothik\ReceiptStore::find( (int) $id );
		if ( null === $before ) {
			return;
		}
		if ( false === $wpdb->delete( $this->full_table(), array( 'id' => (int) $id ), array( '%d' ) ) ) {
			throw new \RuntimeException( 'Database delete failed.' );
		}
		Support::fire( 'kafela_receipt', 'deleted', (int) $id, $before );
	}

	/**
	 * {@inheritdoc}
	 */
	public function restore( $id, array $before ) {
		return null !== $this->get( $id ) || $this->insert_row( $before, (int) $id ) > 0;
	}

	/**
	 * Insert a row as it was, demo flag and creation time included (ReceiptStore::insert() cannot set the id).
	 *
	 * @param array $record Receipt.
	 * @param int   $id     Row id, 0 for the next free one.
	 * @return int Row id, 0 on failure.
	 */
	private function insert_row( array $record, $id ) {
		global $wpdb;
		$data    = $this->merge( \Pothik\ReceiptStore::empty(), $record );
		$row     = array(
			'created_gmt' => ! empty( $record['created_gmt'] ) ? (string) $record['created_gmt'] : gmdate( 'Y-m-d H:i:s' ),
			'name'        => mb_substr( $data['name'], 0, 80 ),
			'amount'      => $data['amount'],
			'channel'     => mb_substr( $data['channel'], 0, 10 ),
			'trx'         => mb_substr( $data['trx'], 0, 40 ),
			'pay_date'    => mb_substr( $data['date'], 0, 20 ),
			'note'        => $data['note'],
			'demo'        => ! empty( $record['demo'] ) ? 1 : 0,
		);
		$formats = array( '%s', '%s', '%d', '%s', '%s', '%s', '%s', '%d' );
		if ( $id > 0 ) {
			$row['id'] = $id;
			$formats[] = '%d';
		}
		return false === $wpdb->insert( $this->full_table(), $row, $formats ) ? 0 : (int) $wpdb->insert_id;
	}

	/**
	 * Move a site that synced the single receipt to the table. Runs once, after Kafela's own migration
	 * (which happens while Kafela boots).
	 *
	 * Kafela migrates the option only during its upgrade, so receipts the app saved in the option after
	 * that are invisible to Kafela. They become a row here instead of being lost.
	 *
	 * @return void
	 */
	public function adopt_table() {
		global $wpdb;
		if ( get_option( self::TABLE_FLAG ) ) {
			return;
		}
		$table = $this->full_table();
		if ( $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $table ) ) ) !== $table ) {
			return; // Without the table every synced receipt would look deleted.
		}
		if ( ! add_option( self::TABLE_FLAG, '1' ) ) {
			return; // Another request is doing it.
		}

		$known  = Records::find( $this->key(), self::LEGACY_ID );
		$stored = get_option( self::LEGACY_OPTION, null );
		if ( is_array( $stored ) ) {
			$empty  = \Pothik\ReceiptStore::empty();
			$record = array_merge( $empty, array_intersect_key( array_filter( $stored, 'is_scalar' ), $empty ) );
			if ( absint( $record['amount'] ) > 0 || '' !== $record['name'] . $record['trx'] . $record['note'] ) {
				// Keep id 1 when devices know the receipt by it and Kafela has not used it for another one.
				$keep_id = $known && empty( $known['deleted'] ) && null === $this->get( self::LEGACY_ID );
				if ( $this->insert_row( $record, $keep_id ? self::LEGACY_ID : 0 ) < 1 ) {
					delete_option( self::TABLE_FLAG ); // Try again on the next request; the option is still there.
					return;
				}
			}
			delete_option( self::LEGACY_OPTION );
		}

		// Id 1 may hold another receipt now, or none: give devices a new revision.
		$exists = null !== $this->get( self::LEGACY_ID );
		if ( $known && ( $exists || empty( $known['deleted'] ) ) ) {
			Tracker::touch( $this->key(), self::LEGACY_ID, $exists ? 'upsert' : 'delete', 'other' );
		}
		// Undoing a change of the single receipt could overwrite or delete a real row.
		Snapshots::remove_entity( $this->key() );

		// Walk the rows again: a finished baseline only knew id 1.
		$state = Baseline::state();
		if ( isset( $state[ $this->key() ] ) ) {
			unset( $state[ $this->key() ] );
			update_option( Baseline::OPTION, $state, false );
		}
	}

	/**
	 * Row id of the receipt a save hook reports.
	 *
	 * Kafela passes the old receipt (with its id) and the new values (without an id). For a new receipt
	 * the old one is empty, so the newest row with these values is the one just inserted.
	 *
	 * @param mixed $before Receipt before the save, or an empty array.
	 * @param mixed $after  Saved values.
	 * @return int 0 when unknown.
	 */
	private function saved_id( $before, $after ) {
		global $wpdb;
		if ( is_array( $before ) && ! empty( $before['id'] ) ) {
			return (int) $before['id'];
		}
		if ( ! is_array( $after ) ) {
			return 0;
		}
		$after = $this->merge( \Pothik\ReceiptStore::empty(), $after );
		$table = $this->full_table();
		return (int) $wpdb->get_var(
			$wpdb->prepare(
				"SELECT id FROM `{$table}` WHERE name = %s AND amount = %d AND channel = %s AND trx = %s AND pay_date = %s AND note = %s ORDER BY id DESC LIMIT 1",
				$after['name'],
				$after['amount'],
				$after['channel'],
				$after['trx'],
				$after['date'],
				$after['note']
			)
		);
	}

	/**
	 * Hook Kafela's save and delete handlers and demo data so they reach the change log.
	 *
	 * @return void
	 */
	public function register_hooks() {
		$this->adopt_table();

		add_action(
			'pothik_receipt_saved',
			function ( $before, $after = array() ) {
				Support::track( 'kafela_receipt', $this->saved_id( $before, $after ) );
			},
			10,
			2
		);
		add_action(
			'pothik_receipt_deleted',
			static function ( $id ) {
				Support::track( 'kafela_receipt', (int) $id, 'delete' );
			}
		);
		add_action(
			'pothik_demo_data',
			function ( $state ) {
				global $wpdb;
				if ( 'removed' === $state ) {
					Support::reconcile( 'kafela_receipt' );
					return;
				}
				$table = $this->full_table();
				foreach ( (array) $wpdb->get_col( "SELECT id FROM `{$table}` WHERE demo = 1" ) as $row_id ) {
					Support::track( 'kafela_receipt', (int) $row_id );
				}
			}
		);
	}
}
