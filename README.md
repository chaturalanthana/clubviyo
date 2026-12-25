# ClubERP

Sports club management for rugby clubs. PERN stack, multi-tenant, UI mirrored from iBilz.

## Setup

```bash
pnpm install
pnpm db:up
```

Keep `db:up` running, then in another terminal:

```bash
copy .env.example .env
pnpm db:migrate
pnpm db:seed
pnpm dev
```

- Web: http://localhost:5175
- Club login: `clubadmin@cluberp.local` / `ClubERP!club1`
- Platform admin: http://localhost:5175/admin/login — `admin@cluberp.local` / `ClubERP!admin1`

Email and SMS are logged when provider keys are blank.
