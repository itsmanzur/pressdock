<?php
/**
 * Books: a post type with meta, a featured image and a taxonomy.
 *
 * @package AcmeLibrary
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Pressdock adapter for the acme_book post type.
 */
class Acme_Book_Adapter extends \Pressdock\Adapters\AbstractPostAdapter {

	/**
	 * {@inheritdoc}
	 */
	public function key() {
		return 'acme_book';
	}

	/**
	 * {@inheritdoc}
	 */
	public function label() {
		return 'Books';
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
	public function post_type() {
		return 'acme_book';
	}

	/**
	 * {@inheritdoc}
	 */
	public function fields() {
		return array(
			'title'  => array(
				'type'     => 'string',
				'label'    => 'Title',
				'required' => true,
				'storage'  => array( 'post_field' => 'post_title' ),
			),
			'status' => array(
				'type'    => 'enum',
				'label'   => 'Status',
				'options' => array(
					'draft'   => 'Draft',
					'publish' => 'Published',
				),
				'storage' => array( 'post_field' => 'post_status' ),
			),
			'isbn'   => array(
				'type'       => 'string',
				'label'      => 'ISBN',
				'max_length' => 13,
				'storage'    => array( 'meta' => '_acme_isbn' ),
			),
			'pages'  => array(
				'type'  => 'int',
				'label' => 'Pages',
			),
			'cover'  => array(
				'type'    => 'media',
				'label'   => 'Cover',
				'storage' => array( 'thumbnail' => true ),
			),
			'genres' => array(
				'type'    => 'list',
				'label'   => 'Genres',
				'storage' => array( 'taxonomy' => 'acme_genre' ),
			),
		);
	}

	/**
	 * Accept "978-0-306-40615-7" as well as "9780306406157".
	 *
	 * @param array    $data Raw data.
	 * @param int|null $id   Record id.
	 * @return array
	 */
	public function normalize( array $data, $id = null ) {
		unset( $id );
		if ( isset( $data['isbn'] ) && is_string( $data['isbn'] ) ) {
			$data['isbn'] = strtoupper( preg_replace( '/[\s-]/', '', $data['isbn'] ) );
		}
		return $data;
	}

	/**
	 * {@inheritdoc}
	 */
	public function validate( array $data, $id = null ) {
		unset( $id );
		if ( ! empty( $data['isbn'] ) && ! preg_match( '/^(\d{9}[\dX]|\d{13})$/', $data['isbn'] ) ) {
			return new WP_Error( 'acme_bad_isbn', 'An ISBN has 10 or 13 digits.', array( 'field' => 'isbn' ) );
		}
		if ( isset( $data['pages'] ) && $data['pages'] < 0 ) {
			return new WP_Error( 'acme_bad_pages', 'Pages cannot be negative.', array( 'field' => 'pages' ) );
		}
		return isset( $data['status'] ) ? $this->check_status_capability( $data['status'] ) : true;
	}
}
