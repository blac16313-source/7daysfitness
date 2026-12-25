# 7DaysFitness gym management

A simple website for managing members, staff and membership plans.
Data is stored in the gym's Supabase database. Staff sign in with email and password.

## Files

- `index.html` and `style.css`: the public gym website at the main link
- `app/index.html`: the management software, at `/app/`
- `app/app.js`: the management app logic
- `app/config.js`: the Supabase project URL and public (publishable) key
- `supabase/schema.sql`: the database tables and security rules

## One-time setup

1. **Create the tables.** In the gym's Supabase project, open **SQL Editor**, paste the whole of `supabase/schema.sql`, and click **Run**.
2. **Turn off public sign-up.** Go to **Authentication → Sign In / Providers** and turn off "Allow new users to sign up". Only accounts you create should be able to sign in.
3. **Create staff accounts.** Go to **Authentication → Users → Add user**, enter the staff member's email and a password, and tick **Auto Confirm User**.
4. **Deploy.** Connect this GitHub repo to a Vercel project. Vercel will publish the site on every push to `main`.

## Notes

- Never put the `service_role` or secret key in this repo. Only the publishable key in `config.js` is safe to share.
- Records saved in the old version of the site (in one browser's storage) are not moved to the database. Add them again, or ask for a one-time import.
