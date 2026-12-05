<?php
/**
 * Checks registered adapters for mistakes a developer can fix.
 *
 * @package Pressdock
 */

namespace Pressdock\Dev;

use Pressdock\Adapters\AbstractPostAdapter;
use Pressdock\Adapters\AbstractTableAdapter;
use Pressdock\Contracts\EntityAdapter;
use Pressdock\Contracts\EnumerableAdapter;
use Pressdock\Registry;
use Pressdock\Sync\Validator;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Used by `wp pressdock check-adapters` and the tests. Reports problems; never changes anything.
 */
final class AdapterCheck {

	/**
	 * Problems found.
	 *
	 * @var array[]
	 */
	private $problems = array();

	/**
	 * Check every adapter, including ones an administrator switched off.
	 *
	 * @return array[] Each: entity, level (error|warning), message.
	 */
	public static function run() {
		$check = new self();
		$check->registrations();
		foreach ( Registry::all( true ) as $adapter ) {
			$check->adapter( $adapter );
		}
		return $check->problems;
	}

	/**
	 * Add a problem.
	 *
	 * @param string $entity  Entity key or ''.
	 * @param string $level   error|warning.
	 * @param string $message Message.
	 * @return void
	 */
	private function add( $entity, $level, $message ) {
		$this->problems[] = array(
			'entity'  => $entity,
			'level'   => $level,
			'message' => $message,
		);
	}

	/**
	 * What the filter returns before the registry drops bad entries.
	 *
	 * @return void
	 */
	private function registrations() {
		$seen = array();
		foreach ( (array) apply_filters( 'pdock_register_entities', array() ) as $adapter ) {
			if ( ! $adapter instanceof EntityAdapter ) {
				$this->add( '', 'error', sprintf( 'A registered value (%s) does not implement Pressdock\Contracts\EntityAdapter; it is ignored.', is_object( $adapter ) ? get_class( $adapter ) : gettype( $adapter ) ) );
				continue;
			}
			$key = $adapter->key();
			if ( ! is_string( $key ) || ! preg_match( '/^[a-z0-9_]{1,64}$/', $key ) ) {
				$this->add( is_scalar( $key ) ? (string) $key : '', 'error', sprintf( 'Key of %s must be 1-64 characters of a-z, 0-9 and _; the adapter is ignored.', get_class( $adapter ) ) );
				continue;
			}
			if ( isset( $seen[ $key ] ) ) {
				$this->add( $key, 'warning', sprintf( '%s replaces %s, registered earlier with the same key.', get_class( $adapter ), $seen[ $key ] ) );
			}
			$seen[ $key ] = get_class( $adapter );
		}
	}

	/**
	 * Check one adapter.
	 *
	 * @param EntityAdapter $adapter Adapter.
	 * @return void
	 */
	private function adapter( EntityAdapter $adapter ) {
		$key = $adapter->key();
		foreach ( array( 'label', 'group' ) as $method ) {
			$value = $adapter->$method();
			if ( ! is_string( $value ) || '' === trim( $value ) ) {
				$this->add( $key, 'error', sprintf( '%s() must return a non-empty string.', $method ) );
			}
		}

		$schema = $adapter->schema();
		if ( ! is_array( $schema ) || array() === $schema ) {
			$this->add( $key, 'error', 'schema() must return at least one field.' );
		} else {
			$this->fields( $key, $schema, '' );
		}

		if ( ! method_exists( $adapter, 'can' ) ) {
			foreach ( array( 'read', 'create', 'update', 'delete' ) as $action ) {
				$cap = $adapter->capability( $action );
				if ( ! is_string( $cap ) || '' === $cap ) {
					$this->add( $key, 'error', sprintf( 'capability( "%s" ) must return a capability name.', $action ) );
				}
			}
		}

		if ( ! $adapter instanceof EnumerableAdapter ) {
			$this->add( $key, 'warning', 'Records that existed before the first sync do not appear in the apps. Implement Pressdock\Contracts\EnumerableAdapter.' );
		}
		if ( $adapter instanceof AbstractPostAdapter && ! post_type_exists( $adapter->post_type() ) ) {
			$this->add( $key, 'error', sprintf( 'Post type "%s" is not registered.', $adapter->post_type() ) );
		}
		if ( $adapter instanceof AbstractTableAdapter ) {
			$this->table( $adapter );
		}
	}

	/**
	 * Check field definitions.
	 *
	 * @param string $key    Entity key.
	 * @param array  $schema Fields.
	 * @param string $prefix Parent field name for objects.
	 * @return void
	 */
	private function fields( $key, array $schema, $prefix ) {
		$entities = Registry::all( true );
		foreach ( $schema as $name => $field ) {
			$label = $prefix . $name;
			if ( ! is_array( $field ) ) {
				$this->add( $key, 'error', sprintf( 'Field "%s" must be an array.', $label ) );
				continue;
			}
			if ( '' === $prefix && 'id' === $name ) {
				$this->add( $key, 'error', 'Do not define a field named "id"; records carry their id already.' );
			}
			if ( ! is_string( $name ) || ! preg_match( '/^[A-Za-z0-9_]{1,64}$/', $name ) ) {
				$this->add( $key, 'warning', sprintf( 'Field name "%s" should use only letters, digits and _.', $label ) );
			}
			if ( ! isset( $field['type'] ) ) {
				$this->add( $key, 'warning', sprintf( 'Field "%s" has no type; it is treated as "string".', $label ) );
				continue;
			}
			$type = $field['type'];
			if ( ! in_array( $type, Validator::types(), true ) ) {
				$this->add( $key, 'error', sprintf( 'Field "%s" has unknown type "%s".', $label, is_scalar( $type ) ? $type : gettype( $type ) ) );
				continue;
			}
			if ( 'enum' === $type && array() === Validator::enum_values( $field ) ) {
				$this->add( $key, 'error', sprintf( 'Enum field "%s" needs "options".', $label ) );
			}
			if ( 'relation' === $type ) {
				if ( empty( $field['target'] ) ) {
					$this->add( $key, 'error', sprintf( 'Relation field "%s" needs "target", the key of another entity.', $label ) );
				} elseif ( ! isset( $entities[ $field['target'] ] ) ) {
					$this->add( $key, 'warning', sprintf( 'Relation field "%s" points to "%s", which is not registered right now.', $label, $field['target'] ) );
				}
			}
			if ( 'object' === $type ) {
				if ( empty( $field['properties'] ) || ! is_array( $field['properties'] ) ) {
					$this->add( $key, 'error', sprintf( 'Object field "%s" needs "properties".', $label ) );
				} else {
					$this->fields( $key, $field['properties'], $label . '.' );
				}
			}
			if ( ! empty( $field['readonly'] ) && ! empty( $field['required'] ) ) {
				$this->add( $key, 'warning', sprintf( 'Field "%s" is both read-only and required; required is ignored.', $label ) );
			}
		}
	}

	/**
	 * Table, primary key and columns of a table adapter.
	 *
	 * @param AbstractTableAdapter $adapter Adapter.
	 * @return void
	 */
	private function table( AbstractTableAdapter $adapter ) {
		global $wpdb;
		$key   = $adapter->key();
		$table = $wpdb->prefix . $adapter->table();
		// Read-only metadata queries for a developer command.
		if ( $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( $table ) ) ) !== $table ) { // phpcs:ignore WordPress.DB.DirectDatabaseQuery
			$this->add( $key, 'error', sprintf( 'Table "%s" does not exist.', $table ) );
			return;
		}
		$columns = (array) $wpdb->get_col( "SHOW COLUMNS FROM `{$table}`" ); // phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$wanted  = array( $adapter->primary_key() => 'primary key' );
		foreach ( $adapter->fields() as $name => $field ) {
			$column            = isset( $field['column'] ) ? $field['column'] : $name;
			$wanted[ $column ] = sprintf( 'field "%s"', $name );
			$type              = isset( $field['type'] ) ? $field['type'] : 'string';
			if ( in_array( $type, array( 'list', 'object' ), true ) ) {
				$this->add( $key, 'warning', sprintf( 'Field "%s" is of type "%s": override build() and to_columns() to store it.', $name, $type ) );
			}
		}
		foreach ( $wanted as $column => $what ) {
			if ( ! in_array( $column, $columns, true ) ) {
				$this->add( $key, 'error', sprintf( 'Column "%s" (%s) is missing from table "%s".', $column, $what, $table ) );
			}
		}
	}
}
