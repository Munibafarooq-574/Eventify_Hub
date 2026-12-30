# Welcome to your Expo app 👋

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.

## Invitation links (organizer/guest routing)

Shared RSVP links remain `https://eventify-hub.onrender.com/p/i#<key>`. A verified native link opens WEncia and checks the saved session against the invitation owner on the server. The organizer sees the existing private preview and status; signed-out or non-owner app users are sent to the public RSVP page on a non-associated path. Network or authentication errors cannot silently become an organizer preview. No phone-number matching, extra organizer login, or session token in a shared URL is used.

Deployment checklist:

1. In the Render backend environment set `WENCIA_IOS_TEAM_ID` to the actual ten-character Apple Developer Team ID and `WENCIA_ANDROID_SHA256_FINGERPRINTS` to the comma-separated SHA-256 fingerprints of the signing certificates of the distributed Android build(s). These are public signing identifiers, not passwords or private keys. Without valid values, the server deliberately returns empty associations.
2. Deploy the backend and verify HTTP 200 JSON from `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`. Association is limited to `/p/i` by the iOS paths and Android manifest.
3. Build and install a new signed native development/production app after the association configuration is deployed. Expo Go / Metro reload alone cannot register verified app links. For iOS, confirm Associated Domains entitlement in the provisioning profile; on Android, use the fingerprint of the exact APK/AAB signing certificate (including Play App Signing if applicable).
4. Tap the same shared link from WhatsApp on a signed-in organizer device, a signed-in non-owner device and a browser-only guest. The organizer should see the private card and status, the guests the response page. Test both cold and already-running app, an invalid link, expired session and resend/refresh. Browser or OS user settings may keep a link in a browser; browser-only access cannot discover a native login, so the organizer should use the app's Planner preview in that case.

Unit checks: `node --test scripts/invitation-link.test.cjs`. Never put the example signing identifiers from the tests into production.

### Expo Go browser connection (no Apple membership required)

For organizer testing on an iPhone using Expo Go, open **Guest List → Preview invitation** for a guest whose share link already exists (or use Send → guest menu → Preview invitation). Choose **Connect browser**. WEncia shows a six-digit code and opens the private connection page in the device's default browser. Enter the code within five minutes. After connecting, the invitation displays Organizer Preview in that browser. Opening the normal WhatsApp invitation URL in the same browser profile will show the organizer preview for events owned by the connected account; other guests still have the public RSVP page. If WhatsApp opens an isolated browser, choose Open in Safari (or the browser you connected).

The connection lasts until the authenticated app token's expiry, at most 24 hours, and can be explicitly ended with Disconnect browser. If the app is signed out locally, disconnect the browser separately; account blocking or session-version revocation invalidates it on the server. No mobile number matching, Apple signing configuration or special Expo Go linking is needed. The guest URL remains unchanged.

This flow uses the live Render origin, so deploy the backend and refresh Expo Go first. Do not send the connection code or private connection link to guests. Targeted mobile check: `node --test scripts/planner-browser-connection.test.cjs`.
