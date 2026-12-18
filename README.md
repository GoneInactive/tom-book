# The Spirit of Christmas

A book that writes itself. An iPad hidden inside a real book shows parchment
pages, and a treasure hunt appears on them in handwriting.

- **The book** (`/b/<secret key>`) is what the iPad shows.
- **The control page** (`/`) is where the parents write hunts, turn pages and
  send live messages. It needs a password and works well on a phone.

## How it behaves

- A tap moves on: the words blow away as snow and the next page writes itself.
  A tap during writing speeds the pen up. Tapping the left edge, or swiping
  right, goes back, and pages already read settle back out of the snow.
- Each hunt has its own handwriting, chosen from six fonts on the control page.
- Quick messages are saved phrases that can be sent with one tap.
- A page marked "Only we can turn this page" waits for the control page, so clues
  cannot be skipped. If the iPad loses its connection for 20 seconds, these pages
  open with a tap, so the hunt is never stuck.
- A live message gets its own page. A tap then returns to the clue.
- The hunt is stored on the iPad and works without Wi-Fi once the book has been
  opened online over HTTPS. Live messages need Wi-Fi.
- If an iPad breaks, open the same link on another one. It continues from the same page.

## Run it locally

Needs Node 20 or newer. There is nothing to install.

    ADMIN_PASSWORD='at least ten characters' npm start

## Put it on a server

    cp .env.example .env      # set ADMIN_PASSWORD
    docker compose up -d --build

The app then listens on `127.0.0.1:8080`. HTTPS is required for the iPad to keep
its offline copy, so put it behind one of these:

- **A proxy you already run:** point a domain at `127.0.0.1:8080`. The proxy must
  set `X-Forwarded-For` and `X-Forwarded-Proto`, and allow long-lived responses.
  For nginx:

      location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
      }

- **No proxy yet:** set `DOMAIN` in `.env`, point its DNS at the server, and run
  `docker compose --profile caddy up -d --build`. Caddy gets the certificate.

Then open the site, sign in, and follow "Set up the iPad" at the bottom.

| Setting | Meaning |
|---|---|
| `ADMIN_PASSWORD` | Required, 10 characters or more. Changing it signs everyone out. |
| `PORT`, `DATA_DIR` | Default to `8080` and `./data`. |
| `TRUST_PROXY=1` | Set only behind a proxy. Compose sets it for you. |

## Backups

Every hunt lives in one file, `book.json`, which also holds the book's secret link:

    docker compose cp book:/data/book.json ./book-backup.json

## Each year

A week or two before Christmas: charge and update the iPad, open the book on
Wi-Fi, archive last year's hunt, write the new one, choose "Put in the book", and play it through once.
Then press "Start over".

## Tests

    npm test
