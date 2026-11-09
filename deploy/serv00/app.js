// Phusion Passenger startup file for Serv00.
// Serv00 runs ~/domains/DOMAIN/public_nodejs/app.js. Passenger intercepts the
// server's listen() call and gives it its own socket, so PORT/HOST are ignored.
//
// Dynamic import() is valid in both CommonJS and ES modules, so this file works
// whichever way Node interprets .js in the deployed folder.
import('./dist-server/server.mjs').catch(error => {
  console.error('Commander Wars failed to start:', error);
  process.exit(1);
});
