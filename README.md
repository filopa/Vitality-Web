This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://github.com/vercel/next.js/tree/canary/packages/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.js`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Authentication and Realtime Database

Firebase Authentication in the browser owns login, persistence, and logout. Protected API requests use a Firebase ID token in the `Authorization` header; the backend verifies it with Firebase Admin and reads the user's role and verification status from Realtime Database. The application does not use a backend session cookie.

The client can read a user's private profile and their own follower/following relationships under the rules in `database.rules.json`. Public profile pages use the allowlisted `publicProfiles` projection; health, contact, and other private fields are not included.

Before deploying, run `npm run test:database-rules` and `npm run test:storage-rules` against their Firebase emulators. `npm run backfill:public-profiles` reports the migration without writing; review its output before explicitly applying it with `npm run backfill:public-profiles -- --apply`. Before enabling the global posts feed, run `node src/scripts/backfill-feed-posts.mjs` to review the existing posts, then use `node src/scripts/backfill-feed-posts.mjs --apply` to build its index.

## Post media uploads

Post photos upload from the browser to Backblaze B2. Videos upload from the browser to Bunny Stream using resumable TUS uploads. Video draft data and the selected file are stored locally in the browser so an interrupted upload can resume automatically after a refresh; the video still needs to be published from the composer after the upload finishes. Local video data is removed after publishing or removing the attachment. Photo uploads do not have this automatic refresh recovery.

## Chat media

Chat attachments upload directly from the browser to Backblaze B2 (images, PDFs, and audio up to 25 MB) or Bunny Stream (videos up to 200 MB, uploaded with TUS and processed by Bunny). Voice notes are recorded in the browser with `MediaRecorder` and uploaded as audio. The chat API verifies upload ownership before it stores a media reference in the message.

## Audio and video calls

One-to-one calls use browser WebRTC with Firebase Realtime Database for authenticated signaling. Bunny Stream remains for uploaded video and is not used for live calls. Calls require camera/microphone permission and a secure browser context (HTTPS, or localhost). STUN is used by default; reliable production connectivity also requires a TURN server. Configure server-only `TURN_URLS` as a comma-separated list such as `turn:turn.example.com:3478?transport=udp,turns:turn.example.com:5349?transport=tcp` and `TURN_SHARED_SECRET` with the matching coturn REST API shared secret (`use-auth-secret` / `static-auth-secret`). The server issues short-lived TURN credentials; do not expose the shared secret through a `NEXT_PUBLIC_` variable. Active calls refresh a short server lease; abandoned calls expire automatically. Deploy the updated `database.rules.json` so only call participants can read signaling data.

## Incoming call notifications and iPhone PWA

Incoming call alerts use Web Push. Generate a VAPID key pair with `npx web-push generate-vapid-keys`, then configure `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` on the server (for example, `https://your-production-domain`). Never prefix the private key with `NEXT_PUBLIC_`. Deploy the updated Realtime Database rules to keep subscription records private to the server and index its lookups.

On iPhone/iPad, use Safari outside Private Browsing, choose **Share → Add to Home Screen**, open Vitality from the new Home Screen icon, sign in, and tap **Enable call notifications**. iOS/iPadOS 16.4 or newer is required for installed-web-app push. Permission is requested only after the user taps the button. Tapping an incoming notification opens Vitality; the user must still accept the call. Web Push does not keep an active WebRTC call alive after the page is closed or refreshed, and it does not bypass browser permissions.

## Feed interactions

The authenticated feed supports likes, comments, reposts, and username mentions. Each post has a dedicated `/posts/{uid}/{postId}` link. The share dialog can send a post to a Vitality user, copy its link, or share it through the device's share sheet and external services. In-app shares appear as links in chat messages. The dashboard notification badge refreshes periodically and updates when notifications are marked read; comment notifications link to the related post and thread. Comment mentions resolve to exact usernames and create notifications. Comments support likes, one-level replies, recent/relevant sorting, and editing or deleting the author's own comments; replies and comment reactions are stored separately from post records.

## Doctor verification

Choosing Doctor at signup keeps the account as a regular member until an administrator approves the verification request. Applicants submit their medical license, identity document, and a selfie with the identity document from their profile. Documents upload directly from the browser to a dedicated **private** Backblaze B2 bucket through short-lived presigned URLs; never use the public `B2_BUCKET` (currently `Video-Dolphin`) for identity documents. Configure `B2_PRIVATE_BUCKET`, `B2_PRIVATE_KEY_ID`, and `B2_PRIVATE_APP_KEY` on the server. Use a bucket-scoped application key with read, write, and delete access to that private bucket, and configure its CORS rules to allow browser PUT requests from the local and production app origins. The server verifies object metadata and file signatures, stores only private object keys in the application record, and grants administrators 60-second signed download links for review.

Verified doctors can submit up to 20 certificates or achievements from their profile. Each submission requires a title, issuing organization, year, and a supporting PDF or image (up to 10 MB). The files use the same private B2 bucket and are only available to administrators through short-lived signed links. Only approved achievement details appear on public profiles; editing an approved item sends it back for review and hides it until it is approved again.

To grant or revoke an administrator, use `npm run admin:set-claim -- grant <firebase-auth-uid>` or `npm run admin:set-claim -- revoke <firebase-auth-uid>`. The command preserves other Firebase custom claims. Administrators can use `/admin` to review provider applications, search and suspend accounts, hide or restore posts, and review post reports. After changing a claim, the administrator must sign in again or refresh their ID token.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
