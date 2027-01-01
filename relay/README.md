# Phone relay

A small Cloudflare Worker that connects a phone to the RayJobPrep app it was paired with. It serves the phone page from `app/phone` and passes messages between the two. It has no database, no accounts and no logs of its own.

## Put it online

You need a Cloudflare account. The free plan is enough to start.

```sh
npx wrangler@4 login
npx wrangler@4 deploy --config relay/wrangler.jsonc
```

Wrangler prints the address, such as `https://rayjobprep-phone.<your-account>.workers.dev`. Put it in `phoneRelay` in `package.json` and build the app. While `phoneRelay` is empty, the app shows nothing about phones.

**Choose the address before you release.** Phones are paired with that address, so changing it later means everyone has to add their phone again. Use your own domain if you plan to have one.

Deploy again after any change to `relay` or `app/phone`. Released apps keep using the deployed page, so keep it working with older versions of the app.

To try the app from source against another relay, set `RAY_PHONE_RELAY` before `npm start`. Phones need HTTPS, so a relay on your own computer only works in a browser on that computer. `node phone.test.mjs` runs everything locally.

## Limits

Cloudflare's free plan has a [daily limit](https://developers.cloudflare.com/durable-objects/platform/pricing). When it is used up, phone access stops until the next day, and the rest of the app keeps working. Each app with a phone added checks its connection every 90 seconds, which is most of the traffic. Apps without a phone never connect.

One room holds 16 connections, a message can be 256 KB, and one address can open 60 connections a minute.

## How it stays private

1. Each computer makes a random secret. Its room is named after a hash of it, and the relay lets only the holder of the secret act as the computer.
2. The QR code holds the room and a code that works once, for 10 minutes. Both follow `#` in the link, which browsers do not send to servers.
3. Phone and computer agree on a key with ECDH, mixed with that code. The relay never sees the code, so it cannot take part or read anything.
4. Every connection gets new AES-GCM keys. Messages are numbered, so a repeated or reordered one ends the connection.
5. The computer checks each request against a short list: see jobs, search, stop, review, submit and check. An approved list of jobs can be submitted once.

The relay can see addresses, times and message sizes. **Whoever controls the relay also controls the phone page**, and a changed page could misuse a phone's access. Protect the Cloudflare account with two-factor sign-in, and deploy only code you have reviewed.
