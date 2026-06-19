# Nodaz Backend

Nodaz Backend is the source of truth for authentication, roles, seller approval, and admin access.

## Admin Access

Admin features are protected by the backend and require a persisted user with `role = admin` in the database.

The frontend only consumes those permissions. It does not grant admin access by itself.

## Initial Admin Bootstrap

When the server starts, it checks whether the database already contains an admin account.

If no admin exists yet, the backend can create one automatically with these environment variables:

```env
ADMIN_EMAIL=admin@nodaz.local
ADMIN_NAME=Nodaz Admin
ADMIN_PASSWORD=admin123
```

In local development, if `ADMIN_PASSWORD` is not provided, the backend falls back to `admin123`.

In production, provide `ADMIN_PASSWORD` explicitly.

## Promote an Existing User

If a user already exists in the database, you can promote that account to admin from the backend:

```bash
npm run admin:promote -- --email=user@example.com
```

You can also pass the email as a positional argument:

```bash
npm run admin:promote -- user@example.com
```

The command updates the existing user to:

- `role = admin`
- `status = active`

## Run

```bash
npm install
npm run start-server
```