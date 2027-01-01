# Postgres Database features

[Project overview](README.md) · [Quick start](README.md#quick-start) · [CLI](README.md#command-line) · [Guide](docs/usage.md)

## Embed PostgreSQL

- Open a database in Node.js or a browser and run SQL through a typed client.
- Execute PL/pgSQL, create indexes and group statements into transactions.

## Control query execution

- Run work on a separate thread and check the open database’s cancellation capability.
- Pass an abort signal to queries and validate returned row shapes at runtime.

## Serve applications

- Start a PostgreSQL server for command-line tools and drivers.
- Use `psql` to query data and manage database objects.
- Open with `{ worker: true }` to serve interactive `COPY FROM STDIN` through `db.protocolWithInput(request, read)`. Forward each intermediate reply to the client, then return one complete frontend message. Return `null` to cancel input. Forward the final reply after the promise resolves. The database worker waits for input while the application continues serving its socket.

[Embedded](README.md#embedded) · [Server](README.md#server) · [Verify the row shape at runtime](README.md#verify-the-row-shape-at-runtime)
