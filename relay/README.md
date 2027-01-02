# Phone relay

A small Cloudflare Worker that connects a phone to the RayJobPrep app it was paired with. It serves the phone page from `app/phone` and passes messages between the two. It has no database, no accounts and no logs of its own.

## Put it online

It runs at `https://phone.raymondjones.dev`. To deploy it, sign in to the Cloudflare account that has that domain:

```sh
npx wrangler@4 login
npx wrangler@4 deploy --config relay/wrangler.jsonc
```

The address is in `routes` in `wrangler.jsonc`, and in `phoneRelay` in `package.json` for the app. **Don't change it after a release.** Phones are paired with that address, so everyone would have to add their phone again. If `phoneRelay` is empty, the app shows nothing about phones.

Deploy again after any change to `relay` or `app/phone`. Released apps keep using the deployed page, so keep it working with older versions of the app.

To try the app from source against another relay, set `RAY_PHONE_RELAY` before `npm start`. Phones need HTTPS, so a relay on your own computer only works in a browser on that computer. `node phone.test.mjs` runs everything locally.

## Limits

Cloudflare's free plan has a [daily limit](https://developers.cloudflare.com/durable-objects/platform/pricing). When it is used up, phone access stops until the next day, and the rest of the app keeps working. Each app with a phone added checks its connection every 90 seconds, which is most of the traffic. Apps without a phone never connect.

One room holds 24 connections, and the computer and phones it accepted always have priority. A message can be 256 KB, a phone can send 100 messages in ten seconds, and one the computer has not accepted only 6 in total.

**Add a rate limiting rule in Cloudflare.** The Worker refuses more than 60 connections a minute from one address, but a refused request still counts toward the daily limit. Only a rule in front of the Worker stops one person from using it up for everyone. In the dashboard, open the domain, then **Security rules**, and create a rate limiting rule for URI paths that start with `/room/`: block an address after 20 requests in 10 seconds. Many addresses at once can still use up the free plan.

## How it stays private

1. Each computer makes a random secret. Its room is named after a hash of it, and the relay lets only the holder of the secret act as the computer.
2. The QR code holds the room and a code that works once, for 10 minutes, while its window is open. Both follow `#` in the link, which browsers do not send to servers.
3. Opening the link connects nothing by itself. The person confirms on the phone, and then on the computer if both show the same number.
4. Phone and computer agree on a key with ECDH, mixed with that code. The relay never sees the code, so it cannot take part or read anything.
5. Every connection gets new AES-GCM keys from that key and a fresh ECDH exchange. Messages are numbered, so a repeated or reordered one ends the connection.
6. The computer checks each request against a short list: see jobs, search, stop, save jobs for the computer, take one back, and mark one as applied. None of them submits an application. Only after the person turned on **Apply from my phone** at the computer, a phone can also start an application, see and answer its questions, and approve it. An approval names the form that was shown and has to include every answer, so it cannot count for another form or be used twice.

Notifications do not pass through the relay. The computer sends them straight to the service of the phone's browser, encrypted for that phone ([RFC 8291](https://www.rfc-editor.org/rfc/rfc8291)). It accepts only the addresses of Google, Apple and Mozilla. The key it signs them with is kept encrypted with the paired phones.

The relay can see addresses, times and message sizes. **Whoever controls the relay also controls the phone page**, and a changed page could misuse a phone's access. Protect the Cloudflare account with two-factor sign-in, and deploy only code you have reviewed.
