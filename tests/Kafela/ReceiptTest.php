<?php
/**
 * Hejazer Kafela receipt adapter.
 *
 * @package Pressdock
 */

use Pressdock\Adapters\Kafela\ReceiptAdapter;
use Pressdock\Registry;
use Pressdock\Store\Records;
use Pressdock\Store\Snapshots;
use Pressdock\Tracker;

/**
 * Entity "kafela_receipt": table {prefix}pothik_receipts.
 */
class Pdock_Kafela_Receipt_Test extends Pdock_Kafela_Test_Case {

	/**
	 * Set up.
	 *
	 * @return void
	 */
	public function set_up() {
		parent::set_up();
		if ( null === Registry::get( 'kafela_receipt' ) ) {
			$this->markTestSkipped( 'This Hejazer Kafela has no receipts table.' );
		}
	}

	/**
	 * A valid receipt payload.
	 *
	 * @param array $over Overrides.
	 * @return array
	 */
	private function receipt_data( array $over = array() ) {
		return array_merge(
			array(
				'name'    => 'Mehjabin Chowdhury',
				'amount'  => '40000',
				'channel' => 'bkash',
				'trx'     => 'BKG8TEST01',
				'date'    => '2026-10-20',
				'note'    => 'Deposit',
			),
			$over
		);
	}

	/**
	 * Fetch a raw table row.
	 *
	 * @param int $id Receipt id.
	 * @return array|null
	 */
	private function row( $id ) {
		global $wpdb;
		return $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$wpdb->prefix}pothik_receipts WHERE id = %d", $id ), ARRAY_A ); // phpcs:ignore WordPress.DB
	}

	/**
	 * What Kafela's own save handler does for a new receipt (it redirects and exits, so it cannot be called).
	 *
	 * @param array $over Overrides.
	 * @return int Receipt id.
	 */
	private function kafela_saves_new( array $over = array() ) {
		$after = $this->receipt_data( $over ) + array( 'demo' => false );
		$id    = Pothik\ReceiptStore::insert( $after );
		do_action( 'pothik_receipt_saved', array(), $after );
		return $id;
	}

	/**
	 * Put the site in the state before the move to the table and run the move.
	 *
	 * @return void
	 */
	private function adopt() {
		delete_option( ReceiptAdapter::TABLE_FLAG );
		Registry::get( 'kafela_receipt' )->adopt_table();
	}

	/**
	 * Create, update and delete through /push with the real table and Kafela's own reader checked.
	 */
	public function test_create_update_delete_and_pull() {
		$uuid   = $this->uuid();
		$create = $this->push_one( $this->op( 'create', 'kafela_receipt', $uuid, $this->receipt_data() ) );
		$this->assertSame( 'applied', $create['status'] );
		$id = $create['remote_id'];

		$row = $this->row( $id );
		$this->assertSame( 'Mehjabin Chowdhury', $row['name'] );
		$this->assertSame( '40000', $row['amount'] );
		$this->assertSame( 'bkash', $row['channel'] );
		$this->assertSame( '2026-10-20', $row['pay_date'] );
		$this->assertSame( '0', $row['demo'] );
		$this->assertFalse( get_option( 'pothik_receipt', false ), 'The old option is not written.' );

		// Kafela itself can read what sync wrote.
		$found = Pothik\ReceiptStore::find( $id );
		$this->assertSame( $this->receipt_data(), array_intersect_key( $found, $this->receipt_data() ) );

		$items = $this->pull_entity( 'kafela_receipt' );
		$this->assertSame( $uuid, $items[ $id ]['uuid'] );
		$this->assertSame( '40000', $items[ $id ]['data']['amount'], 'The amount is a digit string, as in Kafela.' );
		$this->assertSame( '2026-10-20', $items[ $id ]['data']['date'] );
		$this->assertFalse( $items[ $id ]['data']['demo'] );

		$update = $this->push_one(
			$this->op( 'update', 'kafela_receipt', null, array( 'amount' => 55000, 'channel' => 'cash', 'note' => null ), array( 'remote_id' => $id, 'base_revision' => $create['revision'] ) )
		);
		$this->assertSame( 'applied', $update['status'] );
		$row = $this->row( $id );
		$this->assertSame( '55000', $row['amount'], 'A number is accepted too.' );
		$this->assertSame( 'cash', $row['channel'] );
		$this->assertSame( '', $row['note'], 'A null clears the field.' );
		$this->assertSame( 'Mehjabin Chowdhury', $row['name'], 'Untouched fields stay.' );

		$delete = $this->push_one( $this->op( 'delete', 'kafela_receipt', null, null, array( 'remote_id' => $id, 'base_revision' => $update['revision'] ) ) );
		$this->assertSame( 'applied', $delete['status'] );
		$this->assertNull( $this->row( $id ) );
		$this->assertTrue( $this->pull_entity( 'kafela_receipt' )[ $id ]['deleted'] );
	}

	/**
	 * Every receipt is its own record: changing one leaves the others alone.
	 */
	public function test_many_receipts() {
		$first  = $this->push_one( $this->op( 'create', 'kafela_receipt', $this->uuid(), $this->receipt_data() ) );
		$second = $this->push_one( $this->op( 'create', 'kafela_receipt', $this->uuid(), $this->receipt_data( array( 'name' => 'Someone else' ) ) ) );
		$this->assertSame( 'applied', $second['status'] );
		$this->assertNotSame( $first['remote_id'], $second['remote_id'] );
		$this->assertSame( 2, Pothik\ReceiptStore::count() );

		$this->push_one( $this->op( 'delete', 'kafela_receipt', null, null, array( 'remote_id' => $second['remote_id'], 'base_revision' => $second['revision'] ) ) );
		$items = $this->pull_entity( 'kafela_receipt' );
		$this->assertTrue( $items[ $second['remote_id'] ]['deleted'] );
		$this->assertSame( 'Mehjabin Chowdhury', $items[ $first['remote_id'] ]['data']['name'] );
	}

	/**
	 * System columns cannot be written; the demo flag is also forced off on every write.
	 */
	public function test_readonly_fields_are_rejected() {
		foreach ( array( 'demo' => true, 'created_gmt' => '2026-01-01 00:00:00' ) as $field => $value ) {
			$result = $this->push_one( $this->op( 'create', 'kafela_receipt', $this->uuid(), $this->receipt_data( array( $field => $value ) ) ) );
			$this->assertSame( 'error', $result['status'] );
			$this->assertSame( 'pdock_readonly_field', $result['error']['code'] );
			$this->assertSame( $field, $result['error']['field'] );
		}
		$this->assertSame( 0, Pothik\ReceiptStore::count() );

		// A demo receipt loaded by Kafela is turned into a real one by the first sync update.
		Pothik\ReceiptStore::load_demo();
		$id    = Pothik\ReceiptStore::get()['id'];
		$items = $this->pull_entity( 'kafela_receipt' );
		$this->assertTrue( $items[ $id ]['data']['demo'] );
		$update = $this->push_one( $this->op( 'update', 'kafela_receipt', null, array( 'note' => 'Real now' ), array( 'remote_id' => $id, 'base_revision' => $items[ $id ]['revision'] ) ) );
		$this->assertSame( 'applied', $update['status'] );
		$this->assertSame( '0', $this->row( $id )['demo'] );
	}

	/**
	 * A thousands separator would be turned into a wrong amount by absint(); the adapter refuses it instead.
	 */
	public function test_amount_must_be_plain_digits() {
		foreach ( array( '40,000', '-5', '4e3', 'forty' ) as $amount ) {
			$result = $this->push_one( $this->op( 'create', 'kafela_receipt', $this->uuid(), $this->receipt_data( array( 'amount' => $amount ) ) ) );
			$this->assertSame( 'error', $result['status'], $amount );
			$this->assertSame( 'amount', $result['error']['field'], $amount );
		}
		$bad_channel = $this->push_one( $this->op( 'create', 'kafela_receipt', $this->uuid(), $this->receipt_data( array( 'channel' => 'paypal' ) ) ) );
		$this->assertSame( 'error', $bad_channel['status'] );
		$this->assertSame( 0, Pothik\ReceiptStore::count() );
	}

	/**
	 * Receipts that exist before the first pull are listed; later saves and deletes in Kafela follow.
	 */
	public function test_kafela_changes_reach_the_pull() {
		$old  = Pothik\ReceiptStore::insert( $this->receipt_data( array( 'name' => 'Before sync' ) ) );
		$data = $this->pull( 0, array( 'entity' => 'kafela_receipt' ) );
		$this->assertSame( array( $old ), wp_list_pluck( $data['items'], 'remote_id' ) );

		// Two receipts with the same values: the newest one is the one just saved.
		$one  = $this->kafela_saves_new();
		$two  = $this->kafela_saves_new();
		$data = $this->pull( $data['next_cursor'], array( 'entity' => 'kafela_receipt' ) );
		$this->assertSame( array( $one, $two ), wp_list_pluck( $data['items'], 'remote_id' ) );

		$before = Pothik\ReceiptStore::find( $one );
		$after  = $this->receipt_data( array( 'amount' => '41000' ) );
		Pothik\ReceiptStore::update( $one, $after );
		do_action( 'pothik_receipt_saved', $before, $after );
		$data = $this->pull( $data['next_cursor'], array( 'entity' => 'kafela_receipt' ) );
		$this->assertSame( array( $one ), wp_list_pluck( $data['items'], 'remote_id' ) );
		$this->assertSame( '41000', $data['items'][0]['data']['amount'] );

		$GLOBALS['wpdb']->delete( Pothik\ReceiptStore::table_name(), array( 'id' => $two ) );
		do_action( 'pothik_receipt_deleted', $two, $before );
		$data = $this->pull( $data['next_cursor'], array( 'entity' => 'kafela_receipt' ) );
		$this->assertSame( array( $two ), wp_list_pluck( $data['items'], 'remote_id' ) );
		$this->assertTrue( $data['items'][0]['deleted'] );
	}

	/**
	 * Demo data loaded and removed in Kafela.
	 */
	public function test_demo_data_is_tracked() {
		$cursor = $this->pull( 0, array( 'entity' => 'kafela_receipt' ) )['next_cursor'];
		Pothik\ReceiptStore::load_demo();
		do_action( 'pothik_demo_data', 'loaded' );
		$data = $this->pull( $cursor, array( 'entity' => 'kafela_receipt' ) );
		$this->assertCount( 1, $data['items'] );
		$this->assertTrue( $data['items'][0]['data']['demo'] );

		Pothik\ReceiptStore::remove_demo();
		do_action( 'pothik_demo_data', 'removed' );
		$data = $this->pull( $data['next_cursor'], array( 'entity' => 'kafela_receipt' ) );
		$this->assertCount( 1, $data['items'] );
		$this->assertTrue( $data['items'][0]['deleted'] );
	}

	/**
	 * An edit based on an old revision is a conflict that carries Kafela's receipt; nothing is overwritten.
	 */
	public function test_conflict_with_kafela_edit() {
		$create = $this->push_one( $this->op( 'create', 'kafela_receipt', $this->uuid(), $this->receipt_data() ) );
		$id     = $create['remote_id'];
		$before = Pothik\ReceiptStore::find( $id );
		$after  = $this->receipt_data( array( 'amount' => '45000' ) );
		Pothik\ReceiptStore::update( $id, $after );
		do_action( 'pothik_receipt_saved', $before, $after );

		foreach ( array( 'update' => array( 'amount' => '1' ), 'delete' => null ) as $op => $data ) {
			$result = $this->push_one( $this->op( $op, 'kafela_receipt', null, $data, array( 'remote_id' => $id, 'base_revision' => $create['revision'] ) ) );
			$this->assertSame( 'conflict', $result['status'], $op );
			$this->assertSame( '45000', $result['server']['data']['amount'] );
		}
		$this->assertSame( '45000', $this->row( $id )['amount'] );
	}

	/**
	 * Kafela's own hooks fire for sync writes (Pro's activity log listens), with Kafela's arguments and without e-mail.
	 */
	public function test_hooks_fire_without_email() {
		$saved   = array();
		$deleted = array();
		add_action(
			'pothik_receipt_saved',
			static function ( $before, $after ) use ( &$saved ) {
				$saved[] = array( $before, $after );
				wp_mail( 'agency@example.test', 'Receipt saved', 'Body' ); // A careless add-on.
			},
			10,
			2
		);
		add_action(
			'pothik_receipt_deleted',
			static function ( $id, $before ) use ( &$deleted ) {
				$deleted[] = array( $id, $before['name'] );
			},
			10,
			2
		);
		$create = $this->push_one( $this->op( 'create', 'kafela_receipt', $this->uuid(), $this->receipt_data() ) );
		$this->assertSame( 1, $create['revision'], 'The re-fired hook does not count as a second change.' );
		$this->assertCount( 1, $saved );
		$this->assertSame( array(), $saved[0][0] );
		$this->assertSame( $this->receipt_data() + array( 'demo' => false ), $saved[0][1] );

		$this->push_one( $this->op( 'delete', 'kafela_receipt', null, null, array( 'remote_id' => $create['remote_id'], 'base_revision' => 1 ) ) );
		$this->assertSame( array( array( $create['remote_id'], 'Mehjabin Chowdhury' ) ), $deleted );
		$this->assertNoMailAttempted();
	}

	/**
	 * Undo of a delete brings the row back with the same id, creation time and demo flag.
	 */
	public function test_undo_delete_restores_receipt() {
		$id = Pothik\ReceiptStore::insert( $this->receipt_data( array( 'demo' => true ) ) );
		$GLOBALS['wpdb']->update( Pothik\ReceiptStore::table_name(), array( 'created_gmt' => '2026-01-02 03:04:05' ), array( 'id' => $id ) );
		$row      = $this->row( $id );
		$revision = $this->pull_entity( 'kafela_receipt' )[ $id ]['revision'];

		$batch = $this->uuid();
		$this->push( array( $this->op( 'delete', 'kafela_receipt', null, null, array( 'remote_id' => $id, 'base_revision' => $revision ) ) ), $batch );
		$this->assertNull( $this->row( $id ) );

		$this->call( 'POST', '/undo', array( 'batch_id' => $batch ) );
		$this->assertSame( $row, $this->row( $id ) );
		$this->assertFalse( $this->pull_entity( 'kafela_receipt' )[ $id ]['deleted'] );
	}

	/**
	 * Undo of an update and of a create.
	 */
	public function test_undo_update_and_create() {
		$created = $this->uuid();
		$create  = $this->push( array( $this->op( 'create', 'kafela_receipt', $this->uuid(), $this->receipt_data() ) ), $created )[0];
		$id      = $create['remote_id'];
		$updated = $this->uuid();
		$this->push( array( $this->op( 'update', 'kafela_receipt', null, array( 'amount' => '1' ), array( 'remote_id' => $id, 'base_revision' => $create['revision'] ) ) ), $updated );
		$this->assertSame( '1', $this->row( $id )['amount'] );

		$this->call( 'POST', '/undo', array( 'batch_id' => $updated ) );
		$this->assertSame( '40000', $this->row( $id )['amount'] );
		$this->call( 'POST', '/undo', array( 'batch_id' => $created ) );
		$this->assertNull( $this->row( $id ) );
	}

	/**
	 * A receipt the app left in the old option becomes a row and keeps the id the devices know.
	 */
	public function test_leftover_option_keeps_id_one() {
		$uuid = $this->uuid();
		Records::ensure( 'kafela_receipt', 1, $uuid );
		Tracker::touch( 'kafela_receipt', 1 );
		Snapshots::add( 'old-batch', 'kafela_receipt', 1, 'create', null );
		Snapshots::add( 'old-batch', 'kafela_settings', 1, 'update', array( 'agency' => 'X' ) );
		update_option( 'pothik_receipt', $this->receipt_data( array( 'demo' => false ) ), false );

		$this->adopt();
		$this->assertFalse( get_option( 'pothik_receipt', false ) );
		$this->assertSame( 'Mehjabin Chowdhury', Pothik\ReceiptStore::find( 1 )['name'] );
		$items = $this->pull_entity( 'kafela_receipt' );
		$this->assertSame( array( 1 ), array_keys( $items ) );
		$this->assertSame( $uuid, $items[1]['uuid'] );
		$this->assertSame( 2, $items[1]['revision'] );
		$this->assertSame( array( 'kafela_settings' ), wp_list_pluck( Snapshots::for_batch( 'old-batch' ), 'entity' ), 'Only receipt snapshots are dropped.' );

		// Once only: an option that appears later is not Pressdock's business.
		update_option( 'pothik_receipt', $this->receipt_data(), false );
		Registry::get( 'kafela_receipt' )->adopt_table();
		$this->assertSame( 1, Pothik\ReceiptStore::count() );
	}

	/**
	 * Kafela already uses id 1 for another receipt: both survive, and receipts the old adapter never saw are listed.
	 */
	public function test_leftover_option_next_to_kafela_receipts() {
		global $wpdb;
		$this->pull_entity( 'kafela_receipt' ); // Finishes the baseline.
		$wpdb->insert( Pothik\ReceiptStore::table_name(), array( 'id' => 1, 'created_gmt' => '2026-01-01 00:00:00', 'name' => 'Kafela one', 'amount' => 10, 'note' => '' ) );
		$other = Pothik\ReceiptStore::insert( $this->receipt_data( array( 'name' => 'Kafela two' ) ) );
		Tracker::touch( 'kafela_receipt', 1 );
		update_option( 'pothik_receipt', $this->receipt_data( array( 'name' => 'From the app' ) ), false );

		$this->adopt();
		$names = array();
		foreach ( $this->pull_entity( 'kafela_receipt' ) as $id => $item ) {
			$names[ $id ] = $item['data']['name'];
		}
		ksort( $names );
		$this->assertSame( array( 'Kafela one', 'Kafela two', 'From the app' ), array_values( $names ) );
		$this->assertSame( 'Kafela two', $names[ $other ] );
		$this->assertSame( 2, Records::revision( 'kafela_receipt', 1 ), 'Devices get the new content of id 1.' );
	}

	/**
	 * Nothing left of the single receipt: devices get a tombstone. An empty option is just removed.
	 */
	public function test_vanished_single_receipt_is_tombstoned() {
		Tracker::touch( 'kafela_receipt', 1 );
		update_option( 'pothik_receipt', Pothik\ReceiptStore::empty(), false );
		$this->adopt();
		$this->assertSame( 0, Pothik\ReceiptStore::count() );
		$this->assertFalse( get_option( 'pothik_receipt', false ) );
		$this->assertTrue( $this->pull_entity( 'kafela_receipt' )[1]['deleted'] );
	}
}
