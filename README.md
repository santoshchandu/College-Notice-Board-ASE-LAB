# College-Notice-Board-ASE-LAB

A full-stack **College Notice Board** for campus announcements — built for the ASE lab with **zero npm dependencies**.

Post, pin, search and filter notices; every change is stored in SQLite and served through a small JSON API.

![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A524-339933?logo=node.js&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57?logo=sqlite&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)

## Features

- **Notice CRUD** — create, edit and delete announcements from the browser
- **Pin to top** — important notices stay above the rest
- **Priority levels** — `normal`, `high`, `urgent` with colour-coded accents
- **Categories** — Academics, Exams, Events, Placements, Sports, Hostel, General
- **Search** — matches title, notice text and author
- **Expiry dates** — notices past their date are dimmed and marked *Expired*
- **Live stats** — total, pinned, expiring within 7 days, expired
- **Responsive UI** — works on phones, tablets and desktops; keyboard accessible
- **Optional admin password** — reads are public, writes require a password
- **No dependencies** — uses the built-in `node:http` and `node:sqlite` modules

## Tech stack

| Layer     | Choice                                        |
| --------- | --------------------------------------------- |
| Runtime   | Node.js 24+                                   |
| Server    | `node:http` (no Express)                      |
| Database  | SQLite via the built-in `node:sqlite` module  |
| Frontend  | Vanilla HTML, CSS and ES modules              |

## Getting started

Requires **Node.js 24 or newer** (for the stable, flag-free `node:sqlite` module). No `npm install` needed.

```bash
git clone https://github.com/santoshchandu/College-Notice-Board-ASE-LAB.git
cd College-Notice-Board-ASE-LAB
npm start
```

Open <http://localhost:3000>. On first run the application creates `data/notices.db` and seeds five sample notices.

### Configuration

| Variable         | Default | Purpose                                                   |
| ---------------- | ------- | --------------------------------------------------------- |
| `PORT`           | `3000`  | Port the HTTP server listens on                           |
| `ADMIN_PASSWORD` | *unset* | When set, creating/editing/deleting notices requires it   |

```bash
PORT=8080 ADMIN_PASSWORD=secret npm start
```

When a password is configured, the UI asks for it the first time you post, pin, edit or delete a notice, and remembers it for the browser tab.

## Project structure

```
.
├── server.js            # HTTP server, REST API, SQLite access, seeding
├── public/
│   ├── index.html       # Single-page board + notice form dialog
│   ├── styles.css       # Responsive card layout, chips, dialog, toast
│   └── app.js           # API client, rendering, filtering, CRUD actions
├── data/notices.db      # Created at runtime (git-ignored)
└── package.json         # Scripts and engine requirement
```

## API

All responses are JSON. Write endpoints accept an optional `x-admin-password` header when `ADMIN_PASSWORD` is set.

| Method   | Endpoint                | Description                                               |
| -------- | ----------------------- | --------------------------------------------------------- |
| `GET`    | `/api/notices`          | List notices. Query: `q`, `category`, `status=all\|active\|expired` |
| `GET`    | `/api/notices/:id`      | Fetch a single notice                                     |
| `POST`   | `/api/notices`          | Create a notice                                           |
| `PUT`    | `/api/notices/:id`      | Update fields of a notice (partial updates allowed)       |
| `PATCH`  | `/api/notices/:id/pin`  | Pin/unpin. Body: `{ "pinned": true }` or empty to toggle  |
| `DELETE` | `/api/notices/:id`      | Delete a notice                                           |
| `GET`    | `/api/stats`            | Counts: total, pinned, expiring soon, expired, per category |
| `GET`    | `/api/meta`             | Allowed categories and priorities                         |

### Notice object

```json
{
  "id": 1,
  "title": "Mid-semester examination timetable released",
  "body": "The timetable for the mid-semester examinations ...",
  "category": "Exams",
  "priority": "urgent",
  "author": "Examination Cell",
  "pinned": true,
  "expires_on": "2026-12-06",
  "created_at": "2026-11-27T09:00:00.000Z",
  "updated_at": "2026-11-27T09:00:00.000Z",
  "expired": false
}
```

### Example

```bash
curl -X POST http://localhost:3000/api/notices \
  -H 'Content-Type: application/json' \
  -d '{
    "title": "Hackathon registrations open",
    "body": "Team registrations for the 24-hour hackathon close on Friday.",
    "category": "Events",
    "priority": "high",
    "author": "Coding Club",
    "pinned": true,
    "expires_on": "2026-12-10"
  }'
```

Validation errors return `400` with a readable message; unknown ids return `404`.

## Database

A single `notices` table is created automatically:

| Column       | Type    | Notes                                    |
| ------------ | ------- | ---------------------------------------- |
| `id`         | INTEGER | Primary key, autoincrement               |
| `title`      | TEXT    | 5–160 characters                         |
| `body`       | TEXT    | 10–5000 characters                       |
| `category`   | TEXT    | One of the categories in `/api/meta`     |
| `priority`   | TEXT    | `normal`, `high` or `urgent`             |
| `author`     | TEXT    | Defaults to `Administration`             |
| `pinned`     | INTEGER | `0`/`1`                                  |
| `expires_on` | TEXT    | `YYYY-MM-DD`, nullable                   |
| `created_at` | TEXT    | ISO timestamp                            |
| `updated_at` | TEXT    | ISO timestamp                            |

Delete `data/notices.db` to start over with the seed data.

## Notes

- The board is a single user-facing page; there is no separate admin dashboard.
- `data/` and the local `mackey*` key files are git-ignored, so database contents and secrets are never committed.
- For a public deployment put the app behind a reverse proxy (nginx, Caddy) and set `ADMIN_PASSWORD`.

## License

MIT
