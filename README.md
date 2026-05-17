# FarmOS Frontend

Next.js dashboard for the FarmOS management system.

## Service Boundary

This directory is a standalone frontend deployment unit.

- Runtime/build toolchain lives in `frontend` only.
- Frontend config lives in `frontend\.env`.
- Frontend does not read backend secrets.
- Backend integration is only through `NEXT_PUBLIC_API_BASE_URL`.

## Local Setup

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

The dashboard runs at:

```text
http://127.0.0.1:3000
```

## Environment

- `NEXT_PUBLIC_API_BASE_URL`: backend API root, default `http://localhost:8000/api/v1`.
- `NEXT_PUBLIC_DEFAULT_FARM_ID`: optional farm UUID to prefill the dashboard.

## Frontend Deployment Contract

- Deploy the Next.js app as a Node service (or Next-compatible platform).
- Build from `frontend` only:

```bash
cd frontend
npm run build
```

- Runtime start command:

```bash
npm run start
```

- The deployed app only needs frontend env values prefixed with `NEXT_PUBLIC_`.

## Current UX Scope

- Overview page with KPI cards, feed stock, and operational notes.
- Feed management page with feed batch calculator and batch creation form.
- Daily logs page with feed usage, weekly weight, and mortality forms.
- Flock performance page with FCR and mortality summary.
- Reports page with cost ledger entry, feed cost report, and FCR report.

The dashboard loads only live backend data. If no `farm_id` is set or no records exist, it shows setup and empty-state guidance instead of sample records.
