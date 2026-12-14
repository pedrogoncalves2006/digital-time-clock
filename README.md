# Digital Time Clock

A simple time clock system built with JavaScript and a SQL database. Users sign in with their face or password, clock in and out, and the system shows whether they arrived late.

## Features

- Sign up with name, email and password
- Sign in with face recognition (optional) or password
- Clock in and clock out
- Automatic late arrival calculation
- Monthly history with total hours worked
- Admin area to view daily records, change schedules and deactivate accounts

## Technologies

- **Node.js and Express:** server
- **SQLite:** SQL database stored in a single file
- **HTML, CSS and JavaScript:** user interface
- **face-api:** face recognition

## Getting started

You need [Node.js](https://nodejs.org) 24 or newer. There is no database to install.

1. Download the project and open a terminal in its folder.
2. Install the dependencies:

   ```
   npm install
   ```

3. Start the server:

   ```
   npm start
   ```

4. Open http://localhost:3000 and create your account.

**The first account created becomes the administrator.**

If PowerShell blocks `npm`, use `npm.cmd install` and `npm.cmd start` instead.

## How to use

1. Click **Sign up** and fill in your details. To use face recognition, check the consent box and look at the camera.
2. When you arrive, sign in and click **Clock in**.
3. When you leave, click **Clock out**.
4. To open the admin area, sign in with your password and click **Administration**.

## How it works

### Overview

1. The browser shows the pages and uses the camera.
2. The server receives each request, applies the rules and checks permissions.
3. The database stores the users and their records.

### Late arrivals

The default schedule is 08:00 to 17:00, with a 10-minute tolerance. The administrator can change it for each user.

| Clock in | Result |
| --- | --- |
| 07:55 | On time |
| 08:10 | On time (within the tolerance) |
| 08:11 | 11 minutes late |

Only the first clock-in of the day counts as a possible late arrival. Later ones are treated as returning from a break. The time always comes from the server.

If a user forgets to clock out, that field stays empty and the next day starts normally.

### Face recognition

1. The camera captures the face in the browser.
2. The face is converted into 128 numbers.
3. During sign-up, these numbers are saved in the database. The photo is never saved or sent to the server.
4. During sign-in, the system compares the new numbers with the saved ones. If they are similar enough, the user is signed in.

### Database

The `data/timeclock.db` file is created the first time the server starts.

| Table | What it stores |
| --- | --- |
| `users` | Name, email, hashed password, schedule and tolerance |
| `faces` | The numbers that represent each face |
| `records` | Clock-in, clock-out and minutes late |
| `sessions` | Who is signed in |

## Project structure

```
server.js        starts the server
src/
  app.js         API routes
  auth.js        passwords and sessions
  database.js    database tables
  face.js        face comparison
  timeclock.js   clock-in, clock-out and late arrival rules
public/          pages, styles and camera
test/            automated tests
```

Run the tests with `npm test`.

## Limitations

- The system does not check whether a real person is in front of the camera, so a good photo could fool it. For this reason, the admin area and face data changes require signing in with a password.
- By default, it only accepts connections from the same computer. On other devices, the camera only works over HTTPS.
- There is no page for correcting records yet.
- Face data is sensitive personal information. The `data/` folder must not be shared and is already listed in `.gitignore`.
