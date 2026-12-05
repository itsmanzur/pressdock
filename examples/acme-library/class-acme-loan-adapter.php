<?php
/**
 * Loans: rows of a custom table, each pointing to a book.
 *
 * @package AcmeLibrary
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Pressdock adapter for the acme_loans table.
 */
class Acme_Loan_Adapter extends \Pressdock\Adapters\AbstractTableAdapter {

	/**
	 * {@inheritdoc}
	 */
	public function key() {
		return 'acme_loan';
	}

	/**
	 * {@inheritdoc}
	 */
	public function label() {
		return 'Loans';
	}

	/**
	 * {@inheritdoc}
	 */
	public function group() {
		return 'Acme Library';
	}

	/**
	 * {@inheritdoc}
	 */
	public function table() {
		return 'acme_loans';
	}

	/**
	 * {@inheritdoc}
	 */
	public function fields() {
		return array(
			'book'     => array(
				'type'     => 'relation',
				'label'    => 'Book',
				'target'   => 'acme_book',
				'required' => true,
				'column'   => 'book_id',
			),
			'borrower' => array(
				'type'       => 'string',
				'label'      => 'Borrower',
				'required'   => true,
				'max_length' => 120,
			),
			'due'      => array(
				'type'  => 'date',
				'label' => 'Due date',
			),
			'returned' => array(
				'type'  => 'bool',
				'label' => 'Returned',
			),
		);
	}

	/**
	 * Editors manage loans.
	 *
	 * @param string $action read|create|update|delete.
	 * @return string
	 */
	public function capability( $action ) {
		unset( $action );
		return 'edit_others_posts';
	}

	/**
	 * A book must exist, and it can be lent to one person at a time.
	 *
	 * @param array    $data Clean data (only the changed fields on updates).
	 * @param int|null $id   Loan id for updates.
	 * @return WP_Error|true
	 */
	public function validate( array $data, $id = null ) {
		global $wpdb;
		$current = $id ? $this->get( $id ) : null;
		$merged  = array_merge( (array) $current, $data );

		if ( isset( $data['book'] ) && 'acme_book' !== get_post_type( (int) $data['book'] ) ) {
			return new WP_Error( 'acme_no_book', 'This book does not exist.', array( 'field' => 'book' ) );
		}
		if ( empty( $merged['returned'] ) && ! empty( $merged['book'] ) ) {
			$open = (int) $wpdb->get_var( // phpcs:ignore WordPress.DB.DirectDatabaseQuery
				$wpdb->prepare(
					"SELECT id FROM {$wpdb->prefix}acme_loans WHERE book_id = %d AND returned = 0 AND id <> %d LIMIT 1",
					(int) $merged['book'],
					(int) $id
				)
			);
			if ( $open ) {
				return new WP_Error(
					'acme_book_lent',
					'This book is already lent out.',
					array(
						'field'       => 'book',
						'unique'      => true,
						'existing_id' => $open,
					)
				);
			}
		}
		return true;
	}
}
