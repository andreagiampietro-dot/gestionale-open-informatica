<?php
declare(strict_types=1);

error_reporting(E_ALL);
ini_set('display_errors', '0');

spl_autoload_register(function (string $classe): void {
    $file = __DIR__ . '/' . $classe . '.php';
    if (is_file($file)) {
        require $file;
    }
});

function config(): array
{
    static $config = null;
    if ($config === null) {
        $file = getenv('GESTIONALE_CONFIG') ?: dirname(__DIR__) . '/config.php';
        if (!is_file($file)) {
            throw new RuntimeException('Manca config.php: copia config.example.php in config.php');
        }
        $config = require $file;
    }
    return $config;
}

function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $c = config()['db'];
        $pdo = new PDO($c['dsn'], $c['user'] ?? null, $c['pass'] ?? null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_STRINGIFY_FETCHES => false,
        ]);
    }
    return $pdo;
}
