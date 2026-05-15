# Board Voting System

A web-based voting system for association boards to manage and vote on motions such as financial report approvals, budget approvals, and policy changes.

## Features

- **Multiple vote types**: Financial reports, budget approvals, policy changes, elections, and more
- **Role-based access**: Admins can create/manage motions and view all votes; members can vote
- **Token-based auth**: Each member receives a unique access token (no passwords required)
- **Live vote tallies**: Visual progress bars showing approve/reject/abstain counts
- **Motion lifecycle**: Draft → Open → Closed (with automatic pass/fail determination)
- **Vote history**: Members can change votes while voting is open; final votes recorded on close

## Quick Start

```bash
cd backend
pip install -r requirements.txt
python main.py
```

Then open http://localhost:8000 in your browser.

On first run, a demo board is created and member tokens are printed to the console.

## Usage

### Logging In
Each board member has a unique token. Enter it on the login screen.
Admins can view tokens for all members on the Members page.

### As an Admin
- Create new motions from the Dashboard ("+ New Motion")
- Open/close voting on the motion detail page
- View all individual votes once a motion is open
- Add new members from the Members page

### As a Member
- View open votes on the Dashboard
- Click a motion to vote: Approve, Abstain, or Reject
- Change your vote any time while voting is open

## API

The REST API is available at `/api`. All endpoints require `X-Member-Token` header.

| Method | Path | Description |
|--------|------|-------------|
| GET | /api/members/me | Get current member info |
| GET | /api/boards | List all boards |
| POST | /api/boards | Create a board |
| GET | /api/boards/{id}/members | List members |
| POST | /api/boards/{id}/members | Add member (admin) |
| GET | /api/boards/{id}/items | List voting items |
| POST | /api/boards/{id}/items | Create item (admin) |
| GET | /api/boards/{id}/items/{id} | Get item + tally |
| PUT | /api/boards/{id}/items/{id}/status | Open/close item (admin) |
| POST | /api/boards/{id}/items/{id}/votes | Cast or update vote |
| GET | /api/boards/{id}/items/{id}/votes | Get votes |

## Project Structure

```
backend/
  main.py          # FastAPI app, models, routes
  requirements.txt
  board.db         # SQLite database (created on first run)
frontend/
  index.html       # Single-page app shell
  style.css        # Styles
  app.js           # All frontend logic
```
