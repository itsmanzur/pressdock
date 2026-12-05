# Adapter guide

An adapter makes your plugin's data available in the Pressdock apps. You describe the fields; the apps build the grid and forms from that description. Sync, conflicts and undo come with it. The REST side is described in [api-contract.md](api-contract.md).

A complete, tested example plugin is in [examples/acme-library](../examples/acme-library): books as a post type, loans in a custom table. The snippets below are taken from it, shortened.

A plain post type may need no code: an administrator can switch it on under Pressdock → Data sources. Write an adapter when you want your own labels, rules or a custom table.

## 1. Register

Load the adapter class inside the filter callback. Its parent class only exists when Pressdock is active, so your plugin keeps working without it.

```php
add_filter( 'pdock_register_entities', function ( $adapters ) {
	require_once __DIR__ . '/class-acme-book-adapter.php';
	$adapters[] = new Acme_Book_Adapter();
	return $adapters;
} );
```

Add the filter when your plugin file loads, or at the latest before `init` priority 99. Keys use `a-z`, `0-9` and `_`, up to 64 characters. Prefix them: a later adapter with the same key replaces the earlier one.

## 2. A post type

```php
class Acme_Book_Adapter extends \Pressdock\Adapters\AbstractPostAdapter {
	public function key() { return 'acme_book'; }
	public function label() { return 'Books'; }
	public function group() { return 'Acme Library'; }
	public function post_type() { return 'acme_book'; }

	public function fields() {
		return array(
			'title'  => array( 'type' => 'string', 'label' => 'Title', 'required' => true, 'storage' => array( 'post_field' => 'post_title' ) ),
			'status' => array( 'type' => 'enum', 'label' => 'Status', 'options' => array( 'draft', 'publish' ), 'storage' => array( 'post_field' => 'post_status' ) ),
			'isbn'   => array( 'type' => 'string', 'label' => 'ISBN', 'storage' => array( 'meta' => '_acme_isbn' ) ),
			'cover'  => array( 'type' => 'media', 'label' => 'Cover', 'storage' => array( 'thumbnail' => true ) ),
			'genres' => array( 'type' => 'list', 'label' => 'Genres', 'storage' => array( 'taxonomy' => 'acme_genre' ) ),
		);
	}

	public function validate( array $data, $id = null ) {
		return isset( $data['status'] ) ? $this->check_status_capability( $data['status'] ) : true;
	}
}
```

Without `storage`, a field is postmeta under its own name. Admin saves, trash, delete and restore are tracked for you, and the post type's capabilities apply. A new post without a status becomes a draft.

## 3. A custom table

```php
class Acme_Loan_Adapter extends \Pressdock\Adapters\AbstractTableAdapter {
	public function key() { return 'acme_loan'; }
	public function label() { return 'Loans'; }
	public function group() { return 'Acme Library'; }
	public function table() { return 'acme_loans'; } // without the WordPress prefix

	public function fields() {
		return array(
			'book'     => array( 'type' => 'relation', 'label' => 'Book', 'target' => 'acme_book', 'required' => true, 'column' => 'book_id' ),
			'borrower' => array( 'type' => 'string', 'label' => 'Borrower', 'required' => true, 'max_length' => 120 ),
			'due'      => array( 'type' => 'date', 'label' => 'Due date' ),
			'returned' => array( 'type' => 'bool', 'label' => 'Returned' ),
		);
	}

	public function capability( $action ) { return 'edit_others_posts'; }
}
```

The primary key must be an auto-increment integer; override `primary_key()` when it is not called `id`. `capability()` defaults to `manage_options`. Types `list` and `object` need your own `build()` and `to_columns()`.

**Custom tables fire no hooks, so report your own writes.** Otherwise the apps never see them:

```php
if ( class_exists( '\Pressdock\Tracker' ) && ! \Pressdock\Context::is_syncing() ) {
	\Pressdock\Tracker::touch( 'acme_loan', $loan_id, 'upsert' ); // or 'delete'
}
```

Writes made by a sync are tracked already, hence the `is_syncing()` check.

## 4. Fields

| Type | Value |
|---|---|
| `string`, `text`, `html` | text; `html` is filtered with `wp_kses_post` |
| `int`, `float`, `bool` | number or boolean |
| `date` | `Y-m-d` |
| `datetime` | `Y-m-d H:i:s`, GMT |
| `enum` | one of `options`: a list of values, or `value => label` |
| `relation` | id of a record of the entity named in `target` |
| `media` | attachment id |
| `list` | array of strings; `max_items`, `item_max_length` |
| `object` | nested fields described by `properties` |

Every field takes `label` and `required`. `readonly` fields are never written. `create_only` fields can be set only on creation. `max_length` shortens `string` and `text` silently.

With `'options' => array( 'publish' => 'Published' )` the apps show the label and store the value; the server accepts only the value. Use string keys: a map with keys 0, 1, 2… is read as a plain list.

## 5. Your own rules

`validate()` runs after the type checks. On updates `$data` holds only the changed fields. Return `true` or a `WP_Error` that names the field:

```php
return new WP_Error( 'acme_bad_isbn', 'This ISBN is not valid.', array( 'field' => 'isbn' ) );
```

For a duplicate, use the data `array( 'field' => 'isbn', 'unique' => true, 'existing_id' => $id )`; the app then shows a conflict. A field that is not required may arrive as `null`. Throw an exception when `create()`, `update()` or `delete()` fails.

Hold back emails and similar side effects while `\Pressdock\Context::is_syncing()` is true, if a bulk sync should not trigger them.

## 6. Optional methods

| Method | Use |
|---|---|
| `can( $action )` | own permission model; replaces `capability()` |
| `can_object( $action, $id )` | permission per record: `read`, `update`, `delete` |
| `normalize( $data, $id )` | tidy raw input before validation |
| `preferred_uuid( $id )` | reuse a uuid the record already has |
| `refresh()` | runs before each pull; find outside changes and report them with `Tracker::touch()` |
| `register_hooks()` | runs on `init` 99; call the parent method when you extend the post base class |

## 7. Without a base class

Implement `Pressdock\Contracts\EntityAdapter`. Add `EnumerableAdapter` so records that already exist appear in the first sync, and `RestorableAdapter` so undoing a delete brings the record back in place. Without the latter it is created again under a new id.

## 8. Check it

Run the checker. It reports unknown field types, enums without options, relations without a target, missing tables or columns, unregistered post types, duplicate keys and more:

```
wp pressdock check-adapters
```

It exits with an error code when it finds errors, so it can run in CI. Then, on a test site, sync once and then: create, edit and delete a record in the app; edit one in WordPress and sync; edit the same record in both places; undo a sync; and repeat as a user with a lower role. `tests/ExampleAdapterTest.php` does this for the example plugin through the REST API; copy it for your own adapters.
