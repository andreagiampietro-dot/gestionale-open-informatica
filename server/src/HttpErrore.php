<?php
declare(strict_types=1);

final class HttpErrore extends RuntimeException
{
    public function __construct(public readonly int $stato, string $messaggio)
    {
        parent::__construct($messaggio);
    }
}
