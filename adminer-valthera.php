<?php
/** Adminer driver for the ValtheraDB HTTP server. */
namespace Adminer;

add_driver("valthera", "ValtheraDB");

if (isset($_GET["valthera"])) {
	define('Adminer\DRIVER', "valthera");

	class Db extends SqlDb {
		public $extension = "ValtheraDB", $server_info = "1.0", $error = "", $last_id;
		public $_url, $_token = "", $_db_name = "";

		function attach(array $server, $username, $password) {
			$scheme = ($server["scheme"] ?: "http");
			$host = ($server["host"] ?: "127.0.0.1");
			$port = ($server["port"] ?: 14785);
			$path = rtrim((string) $server["path"], "/");
			$this->_url = "$scheme://$host" . ($port ? ":$port" : "") . $path;

			if ($username === "" && $password !== "") {
				$this->_token = $password; // a raw JWT or _wolf_ token can be used instead of logging in
			} elseif ($username !== "" || $password !== "") {
				$login = $this->post("/login", ["login" => $username, "password" => $password], false);
				if ($login === null) {
					return $this->error;
				}
				$this->_token = $login["token"];
			}

			if ($this->_token === "") {
				$this->error = "ValtheraDB token required (log in or paste a token as the password).";
				return $this->error;
			}
			if ($this->post("/auth-check", []) === null) {
				return $this->error;
			}
			return "";
		}

		function select_db($database) {
			$this->_db_name = $database;
			return true;
		}

		function query($query, $unbuffered = false) {
			$this->error = "";
			if (preg_match("~^\\s*(UPDATE|DELETE)\\b~i", $query) && preg_match("~\\s+LIMIT\\s+\\d+\\s*$~i", $query, $match)) {
				$query = substr($query, 0, -strlen($match[0]));
			}
			$response = $this->post("/q/sql-proxy", ["query" => $query, "db" => $this->_db_name]);
			if ($response === null) {
				return false;
			}
			$result = $response["result"] ?? null;
			if (!is_array($result) || !isset($result["columns"], $result["rows"])) {
				$this->error = "Unexpected response from the ValtheraDB SQL proxy.";
				return false;
			}
			return new Result($result["columns"], $result["rows"]);
		}

		function quote($string) {
			return "'" . str_replace("'", "''", $string) . "'";
		}

		function post(string $path, array $data, bool $auth = true) {
			$headers = ["Content-Type: application/json"];
			if ($auth && $this->_token !== "") {
				$headers[] = "Authorization: $this->_token";
			}
			$context = stream_context_create(["http" => [
				"method" => "POST",
				"header" => implode("\r\n", $headers),
				"content" => json_encode($data, JSON_UNESCAPED_UNICODE),
				"ignore_errors" => true,
				"timeout" => 10,
			]]);
			$body = @file_get_contents($this->_url . $path, false, $context);
			if ($body === false) {
				$this->error = "Cannot reach ValtheraDB server at $this->_url$path.";
				return null;
			}
			$response = json_decode($body, true);
			if (!is_array($response)) {
				$this->error = "Invalid response from ValtheraDB server: " . substr($body, 0, 200);
				return null;
			}
			if (!empty($response["err"])) {
				$this->error = (string) ($response["msg"] ?? "ValtheraDB request failed.");
				return null;
			}
			return $response;
		}

		function api(string $op, array $query = []) {
			$response = $this->post("/", ["op" => $op, "db" => $this->_db_name, "query" => $query]);
			return ($response === null ? null : ($response["result"] ?? null));
		}
	}

	class Result {
		public $num_rows;
		private $rows = [], $fields = [], $offset = 0;

		function __construct(array $columns, array $rows) {
			$this->fields = array_map(function ($name) {
				return (object) ["name" => $name, "native_type" => "string"];
			}, $columns);
			foreach ($rows as $row) {
				$assoc = [];
				foreach ($columns as $i => $name) {
					$assoc[$name] = $row[$i] ?? null;
				}
				$this->rows[] = $assoc;
			}
			$this->num_rows = count($this->rows);
		}

		function fetch_assoc() {
			$row = current($this->rows);
			if ($row === false) {
				return false;
			}
			next($this->rows);
			return $row;
		}

		function fetch_row() {
			$row = $this->fetch_assoc();
			return ($row === false ? false : array_values($row));
		}

		function fetch_field() {
			return ($this->fields[$this->offset++] ?? false);
		}
	}

	class Driver extends SqlDriver {
		static $extensions = ["ValtheraDB"];
		static $jush = "valthera";
		static $serverSchemes = ["http", "https"];
		public $primary = "_id";
	}

	function table($idf) {
		return $idf;
	}

	function idf_escape($idf) {
		return $idf;
	}

	function limit($query, $where, $limit, $offset = 0, $separator = " ") {
		return " $query$where" . ($limit ? $separator . "LIMIT $limit" . ($offset ? " OFFSET $offset" : "") : "");
	}

	function limit1($table, $query, $where, $separator = "\n") {
		return limit($query, $where, 1, 0, $separator);
	}

	function get_databases($flush) {
		$result = connection()->post("/getDbList", []);
		return ($result === null ? [] : (array) ($result["result"] ?? []));
	}

	function count_tables(array $databases) {
		return [];
	}

	function tables_list() {
		$result = (array) connection()->api("getCollections");
		$return = [];
		foreach ($result as $name) {
			$return[$name] = "table";
		}
		ksort($return);
		return $return;
	}

	function table_status($name = "", $fast = false) {
		$return = [];
		foreach (($name !== "" ? [$name => 1] : tables_list()) as $table => $type) {
			$return[$table] = ["Name" => $table, "Engine" => "ValtheraDB"];
		}
		return $return;
	}

	function fields($table) {
		$fields = fields_from_edit();
		if ($fields) {
			return $fields;
		}
		$result = connection()->query("SELECT * FROM " . table($table) . " LIMIT 10");
		if (!$result) {
			return [];
		}
		$columns = [];
		while (($row = $result->fetch_assoc()) !== false) {
			foreach ($row as $name => $val) {
				$columns[$name] = true;
			}
		}
		$return = [];
		foreach (array_keys($columns) as $name) {
			$return[$name] = [
				"field" => $name,
				"type" => "text",
				"null" => ($name !== driver()->primary),
				"privileges" => ["insert" => 1, "select" => 1, "update" => 1, "where" => 1, "order" => 1],
			];
		}
		return $return;
	}

	function explain($connection, $query) {
		return false;
	}

	function found_rows(array $table_status, array $where) {
		$query = "SELECT COUNT(*) FROM " . table($table_status["Name"]);
		if ($where) {
			$query .= " WHERE " . implode(" AND ", $where);
		}
		$result = connection()->query($query);
		return ($result ? (int) $result->fetch_row()[0] : null);
	}

	function error() {
		return h(connection()->error);
	}

	function logged_user() {
		$credentials = adminer()->credentials();
		return $credentials[1];
	}

	function last_id($result) {
		return connection()->last_id;
	}

	function collations() {
		return [];
	}

	function support($feature) {
		return ($feature === "sql");
	}

	function db_collation($db, array $collations) {
	}

	function information_schema($db) {
	}

	function is_view(array $table_status) {
		return false;
	}

	function convert_field(array $field) {
	}

	function unconvert_field(array $field, $return) {
		return $return;
	}

	function foreign_keys($table) {
		return [];
	}

	function indexes($table, $connection2 = null) {
		return [];
	}

	function fk_support(array $table_status) {
	}

	function alter_table($table, $name, array $fields, array $foreign, $comment, $engine, $collation, $auto_increment, $partitioning) {
		if ($table === "") {
			return (bool) connection()->query("CREATE TABLE " . table($name));
		}
		return true;
	}

	function drop_tables(array $tables) {
		foreach ($tables as $table) {
			if (!connection()->query("DROP TABLE " . table($table))) {
				return false;
			}
		}
		return true;
	}

	function truncate_tables(array $tables) {
		foreach ($tables as $table) {
			if (!connection()->query("DELETE FROM " . table($table))) {
				return false;
			}
		}
		return true;
	}
}
