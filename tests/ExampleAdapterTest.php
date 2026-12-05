<?php
/**
 * Tests for the example plugin in examples/acme-library and the adapter checker.
 *
 * @package Pressdock
 */

/**
 * The adapter guide's examples must keep working.
 */
class ExampleAdapterTest extends Pdock_Test_Case {

	/**
	 * Create op.
	 *
	 * @param string $entity Entity.
	 * @param array  $data   Data.
	 * @param string $uuid   Uuid.
	 * @return array
	 */
	private function create_op( $entity, array $data, $uuid = null ) {
		return array(
			'op_id'  => $this->uuid(),
			'op'     => 'create',
			'entity' => $entity,
			'uuid'   => $uuid ? $uuid : $this->uuid(),
			'data'   => $data,
		);
	}

	/**
	 * A book and a loan pointing to it, in one batch.
	 *
	 * @param string $batch Batch id.
	 * @return array array( book id, loan result )
	 */
	private function book_and_loan( $batch = null ) {
		$book   = $this->uuid();
		$result = $this->push(
			array(
				$this->create_op(
					'acme_book',
					array(
						'title' => 'Dune',
						'isbn'  => '978-0-441-17271-9',
					),
					$book
				),
				$this->create_op(
					'acme_loan',
					array(
						'book'     => $book,
						'borrower' => 'Rahim',
						'due'      => '2026-12-20',
					)
				),
			),
			$batch
		);
		$this->assertSame( 'applied', $result[0]['status'], wp_json_encode( $result[0] ) );
		$this->assertSame( 'applied', $result[1]['status'], wp_json_encode( $result[1] ) );
		return array( $result[0]['remote_id'], $result[1] );
	}

	/**
	 * Loan row.
	 *
	 * @param int $id Loan id.
	 * @return array|null
	 */
	private function loan_row( $id ) {
		global $wpdb;
		return $wpdb->get_row( $wpdb->prepare( "SELECT * FROM {$wpdb->prefix}acme_loans WHERE id = %d", $id ), ARRAY_A ); // phpcs:ignore
	}

	/**
	 * Both example adapters pass the checker.
	 */
	public function test_examples_pass_the_checker() {
		$mine = array_filter(
			Pressdock\Dev\AdapterCheck::run(),
			static function ( $p ) {
				return 0 === strpos( $p['entity'], 'acme_' );
			}
		);
		$this->assertSame( array(), array_values( $mine ) );
	}

	/**
	 * The checker reports common mistakes.
	 */
	public function test_checker_reports_mistakes() {
		$broken = new class() extends Pressdock\Adapters\AbstractTableAdapter {
			// phpcs:disable
			public function key() { return 'broken_thing'; }
			public function label() { return ''; }
			public function group() { return 'Test'; }
			public function table() { return 'no_such_table'; }
			public function fields() {
				return array(
					'id'     => array( 'type' => 'int' ),
					'kind'   => array( 'type' => 'enum' ),
					'owner'  => array( 'type' => 'relation' ),
					'colour' => array( 'type' => 'color' ),
				);
			}
			// phpcs:enable
		};
		$add    = static function ( $adapters ) use ( $broken ) {
			$adapters[] = $broken;
			$adapters[] = 'not an adapter';
			return $adapters;
		};
		add_filter( 'pdock_register_entities', $add );
		Pressdock\Registry::reset();

		$messages = wp_list_pluck( Pressdock\Dev\AdapterCheck::run(), 'message' );
		$text     = implode( "\n", $messages );
		remove_filter( 'pdock_register_entities', $add );

		foreach ( array( 'not implement', 'label() must', 'named "id"', '"kind" needs "options"', '"owner" needs "target"', 'unknown type "color"', 'does not exist' ) as $needle ) {
			$this->assertStringContainsString( $needle, $text );
		}
	}

	/**
	 * Enum options given as value => label accept the values only.
	 */
	public function test_enum_map_accepts_values_not_labels() {
		$ok = $this->push(
			array(
				$this->create_op(
					'acme_book',
					array(
						'title'  => 'A',
						'status' => 'publish',
					)
				),
			)
		);
		$this->assertSame( 'applied', $ok[0]['status'] );
		$this->assertSame( 'publish', get_post_status( $ok[0]['remote_id'] ) );

		$bad = $this->push(
			array(
				$this->create_op(
					'acme_book',
					array(
						'title'  => 'B',
						'status' => 'Published',
					)
				),
			)
		);
		$this->assertSame( 'error', $bad[0]['status'] );
		$this->assertSame( 'status', $bad[0]['error']['field'] );
	}

	/**
	 * normalize() runs before validate(), and validate() names the field.
	 */
	public function test_book_isbn_is_normalized_and_validated() {
		list( $book ) = $this->book_and_loan();
		$this->assertSame( '9780441172719', get_post_meta( $book, '_acme_isbn', true ) );

		$bad = $this->push( array( $this->create_op( 'acme_book', array( 'title' => 'X', 'isbn' => '12345' ) ) ) );
		$this->assertSame( 'error', $bad[0]['status'] );
		$this->assertSame( 'acme_bad_isbn', $bad[0]['error']['code'] );
		$this->assertSame( 'isbn', $bad[0]['error']['field'] );
	}

	/**
	 * A relation given as the uuid of a record created in the same batch is stored as its id.
	 */
	public function test_loan_relation_resolves_to_book_id() {
		list( $book, $loan ) = $this->book_and_loan();
		$row                 = $this->loan_row( $loan['remote_id'] );
		$this->assertSame( $book, (int) $row['book_id'] );
		$this->assertSame( 'Rahim', $row['borrower'] );
		$this->assertSame( '2026-12-20', $row['due'] );
	}

	/**
	 * A second open loan of the same book comes back as a unique conflict with the existing loan.
	 */
	public function test_second_open_loan_is_a_unique_conflict() {
		list( $book, $loan ) = $this->book_and_loan();
		$result              = $this->push(
			array(
				$this->create_op(
					'acme_loan',
					array(
						'book'     => $book,
						'borrower' => 'Karim',
					)
				),
			)
		);
		$this->assertSame( 'conflict', $result[0]['status'] );
		$this->assertSame( 'unique', $result[0]['reason'] );
		$this->assertSame( $loan['remote_id'], $result[0]['remote_id'] );
		$this->assertSame( 'Rahim', $result[0]['server']['data']['borrower'] );
	}

	/**
	 * Writes made by the plugin itself reach the apps through track().
	 */
	public function test_plugin_writes_are_tracked() {
		list( $book ) = $this->book_and_loan();
		$cursor       = $this->pull( 0, array( 'limit' => 500 ) )['next_cursor'];

		$id   = acme_library_save_loan(
			array(
				'book_id'  => $book,
				'borrower' => 'Salma',
				'returned' => 1,
			)
		);
		$data = $this->pull( $cursor, array( 'entity' => 'acme_loan' ) );
		$this->assertCount( 1, $data['items'] );
		$this->assertSame( $id, $data['items'][0]['remote_id'] );
		$this->assertSame( 'Salma', $data['items'][0]['data']['borrower'] );
		$this->assertTrue( $data['items'][0]['data']['returned'] );

		acme_library_delete_loan( $id );
		$data = $this->pull( $data['next_cursor'], array( 'entity' => 'acme_loan' ) );
		$this->assertCount( 1, $data['items'] );
		$this->assertTrue( $data['items'][0]['deleted'] );
	}

	/**
	 * Undoing a delete re-creates a table row (no RestorableAdapter) and keeps its uuid.
	 */
	public function test_undo_delete_recreates_loan() {
		list( , $loan ) = $this->book_and_loan();
		$record         = Pressdock\Store\Records::find( 'acme_loan', $loan['remote_id'] );
		$batch          = $this->uuid();
		$result         = $this->push(
			array(
				array(
					'op_id'         => $this->uuid(),
					'op'            => 'delete',
					'entity'        => 'acme_loan',
					'uuid'          => $record['uuid'],
					'base_revision' => $loan['revision'],
				),
			),
			$batch
		);
		$this->assertSame( 'applied', $result[0]['status'] );
		$this->assertNull( $this->loan_row( $loan['remote_id'] ) );

		$this->assertSame( 200, $this->call( 'POST', '/undo', array( 'batch_id' => $batch ) )->get_status() );
		$now = Pressdock\Store\Records::find_by_uuid( $record['uuid'] );
		$this->assertNotEmpty( $now );
		$row = $this->loan_row( $now['object_id'] );
		$this->assertSame( 'Rahim', $row['borrower'] );
	}

	/**
	 * Loans need edit_others_posts: an author may not create one.
	 */
	public function test_author_cannot_create_loans() {
		list( $book ) = $this->book_and_loan();
		wp_set_current_user( self::factory()->user->create( array( 'role' => 'author' ) ) );
		$result = $this->push(
			array(
				$this->create_op(
					'acme_loan',
					array(
						'book'     => $book,
						'borrower' => 'Nobody',
						'returned' => true,
					)
				),
			)
		);
		$this->assertSame( 'error', $result[0]['status'] );
		$this->assertSame( 'pdock_forbidden', $result[0]['error']['code'] );
	}
}
