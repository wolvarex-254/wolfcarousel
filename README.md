# wolfcarousel

A small, **fully transparent** carousel-message helper for
[wolfsocket](https://www.npmjs.com/package/wolfsocket). No `eval`, no
string-table obfuscation, no tamper-checks — every line is plain, readable
JavaScript you can audit in under five minutes.

A carousel is an interactive message whose `carouselMessage` holds a list of
cards. Each card is itself a full interactive message: a header (image or
video), body text, footer, and its own native-flow buttons. Buttons use the
same `{ name, buttonParamsJson }` shape as
[wolfbtns](https://www.npmjs.com/package/wolfbtns) — use its `btn.*` builders.

## Install

```bash
npm install wolfcarousel wolfsocket wolfbtns
```

## Usage

```js
import makeWASocket from 'wolfsocket'
import { sendCarousel, card, getCarouselTap } from 'wolfcarousel'
import { btn } from 'wolfbtns'

const sock = makeWASocket({ /* ... */ })

await sendCarousel(sock, jid, {
  cards: [
    card({
      image: { url: 'https://example.com/one.jpg' },
      title: 'Card one',
      body: 'First card body',
      footer: 'WOLF TECH',
      buttons: [btn.reply('Pick this', 'pick_one')]
    }),
    card({
      image: { url: 'https://example.com/two.jpg' },
      title: 'Card two',
      body: 'Second card body',
      buttons: [btn.url('Open site', 'https://wolvarex.com')]
    })
  ]
})
```

Media per card (at most one, and **required** — a card without media shows as
"unsupported message" on the phone, verified live):

- `image: { url }` or `image: { buffer, mimetype }` — uploaded through the socket first
- `video: { url }` or `video: { buffer, mimetype }` — same
- `imageMessage` / `videoMessage` — a ready-made media message, skips the upload
- a bare string for `image` / `video` is treated as a URL

Card layout: `carouselCardType: 'HSCROLL_CARDS'` (default, horizontal-scroll
cards) or `'ALBUM_IMAGE'`. A carousel holds at most 10 cards.

## Reading taps

When the recipient taps a button on a card, WhatsApp replies with a
`templateButtonReplyMessage` carrying which button and which card was tapped:

```js
sock.ev.on('messages.upsert', ({ messages }) => {
  for (const msg of messages) {
    const tap = getCarouselTap(msg)
    if (!tap) continue
    console.log('tapped button', tap.selectedId, 'on card', tap.selectedCarouselCardIndex)
  }
})
```

## Live verification

The message structure is built from the proto already in wolfsocket
(`InteractiveMessage.CarouselMessage`, cards as full interactive messages)
and the relay uses the same `biz` / `interactive` stanza node as wolfbtns.
Two things still need a real phone to confirm:

1. Whether the carousel renders with the `native_flow` stanza node, or wants
   its own type.
2. How many cards a phone actually renders (the 10-card cap here is the
   template-carousel limit).

## License

MIT — see LICENSE.
