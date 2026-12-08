// wolfcarousel -- transparent, unobfuscated carousel-message helper for wolfsocket
// (WOLF TECH). No eval, no string-table obfuscation -- read it, audit it, fork it.
//
// A carousel is an interactive message whose `carouselMessage` holds a list of
// cards. Each card is itself a full interactive message: a header (image or
// video), body text, footer, and its own native-flow buttons. When the
// recipient taps a button on a card, the reply comes back as a
// `templateButtonReplyMessage` carrying `selectedCarouselCardIndex` -- see
// `getCarouselTap` below.
//
// Usage:
//   import { sendCarousel, card } from 'wolfcarousel'
//   import { btn } from 'wolfbtns'   // buttons are the same { name, buttonParamsJson } shape
//   await sendCarousel(sock, jid, {
//       cards: [
//           card({
//               image: { url: 'https://example.com/one.jpg' },
//               title: 'Card one',
//               body: 'First card body',
//               footer: 'WOLF TECH',
//               buttons: [btn.reply('Pick this', 'pick_one')]
//           }),
//           card({
//               image: { url: 'https://example.com/two.jpg' },
//               title: 'Card two',
//               body: 'Second card body',
//               buttons: [btn.url('Open site', 'https://wolvarex.com')]
//           })
//       ]
//   })
//
// Media: pass `image` / `video` as { url } or { buffer, mimetype } and the
// package uploads it through the socket first. Pass a ready-made
// `imageMessage` / `videoMessage` instead to skip the upload.

import { generateWAMessageFromContent, generateWAMessageContent } from 'wolfsocket'

/** Carousel layouts from the proto (InteractiveMessage.CarouselMessage). */
export const CAROUSEL_CARD_TYPES = {
	HSCROLL_CARDS: 1,
	ALBUM_IMAGE: 2
}

/** WhatsApp caps a carousel at 10 cards (the template-carousel limit). */
const MAX_CARDS = 10

function fail(message) {
	throw new Error(`wolfcarousel: ${message}`)
}

/**
 * Build one carousel card. This is only a validated plain object -- the
 * upload and the send happen in `sendCarousel`.
 *
 * @param {object} spec
 * @param {string|object} [spec.image] { url } | { buffer, mimetype } | 'https://...' (uploaded first)
 * @param {string|object} [spec.video] same shape as image
 * @param {object} [spec.imageMessage] ready-made imageMessage (skips upload)
 * @param {object} [spec.videoMessage] ready-made videoMessage (skips upload)
 * @param {string} [spec.title] header title
 * @param {string} [spec.subtitle] header subtitle
 * @param {string} [spec.body] card body text
 * @param {string} [spec.footer] card footer text
 * @param {Array} [spec.buttons] buttons in the wolfbtns shape { name, buttonParamsJson }
 */
export function card(spec = {}) {
	const { image, video, imageMessage, videoMessage, title, subtitle, body, footer, buttons } = spec

	const mediaCount = [image, video, imageMessage, videoMessage].filter(Boolean).length
	if (mediaCount > 1) {
		fail('each card takes at most one media: image, video, imageMessage or videoMessage')
	}
	// Verified live 2026-12-08: a carousel card with no media header renders
	// as "unsupported message" on the phone. WhatsApp carousels are media
	// cards by design, so media is required -- a text-only card is a broken
	// card, and this throws instead of sending one.
	if (mediaCount === 0) {
		fail('each card needs an image or video header -- a carousel card without media shows as "unsupported message" on the phone')
	}
	if (buttons !== undefined) {
		if (!Array.isArray(buttons)) {
			fail('card buttons must be an array -- use the wolfbtns btn.* builders')
		}
		for (const b of buttons) {
			if (!b || typeof b.name !== 'string' || typeof b.buttonParamsJson !== 'string') {
				fail('each card button needs { name, buttonParamsJson } -- use the wolfbtns btn.* builders')
			}
		}
	}

	return { image, video, imageMessage, videoMessage, title, subtitle, body, footer, buttons }
}

/**
 * Resolve one card's media into a ready { imageMessage } or { videoMessage }.
 * A ready-made message passes through untouched; a { url } / { buffer } spec
 * is uploaded through the socket first.
 */
async function resolveCardMedia(sock, cardSpec) {
	if (cardSpec.imageMessage) {
		return { imageMessage: cardSpec.imageMessage }
	}
	if (cardSpec.videoMessage) {
		return { videoMessage: cardSpec.videoMessage }
	}
	if (!cardSpec.image && !cardSpec.video) {
		return null
	}
	if (typeof sock?.waUploadToServer !== 'function') {
		fail('card media needs a connected socket with waUploadToServer -- pass a ready-made imageMessage / videoMessage instead')
	}

	const isVideo = Boolean(cardSpec.video)
	const spec = cardSpec.video || cardSpec.image
	// A bare string is a URL.
	const mediaInput = typeof spec === 'string' ? { url: spec } : spec
	const content = isVideo ? { video: mediaInput } : { image: mediaInput }
	const uploaded = await generateWAMessageContent(content, { upload: sock.waUploadToServer })
	return isVideo ? { videoMessage: uploaded.videoMessage } : { imageMessage: uploaded.imageMessage }
}

/**
 * Send a carousel message.
 *
 * @param {import('wolfsocket').WASocket} sock
 * @param {string} jid
 * @param {object} options
 * @param {Array} options.cards array of cards (use the `card()` builder)
 * @param {string|number} [options.carouselCardType] 'HSCROLL_CARDS' (default) or 'ALBUM_IMAGE'
 * @param {object} [options.contextInfo] raw contextInfo to merge in (e.g. `{ mentionedJid: [...] }`)
 * @param {import('wolfsocket').WAMessage} [options.quoted] message to quote/reply to
 */
export async function sendCarousel(sock, jid, options = {}) {
	const { cards, carouselCardType = 'HSCROLL_CARDS', contextInfo, quoted } = options

	if (!Array.isArray(cards) || cards.length === 0) {
		fail('sendCarousel requires at least one card (pass `cards`)')
	}
	if (cards.length > MAX_CARDS) {
		fail(`a carousel holds at most ${MAX_CARDS} cards, got ${cards.length}`)
	}

	const resolvedType = typeof carouselCardType === 'number'
		? carouselCardType
		: CAROUSEL_CARD_TYPES[carouselCardType]
	if (!resolvedType) {
		fail(`unknown carouselCardType ${JSON.stringify(carouselCardType)} -- use 'HSCROLL_CARDS' or 'ALBUM_IMAGE'`)
	}

	const builtCards = []
	for (const raw of cards) {
		// Accept both card() output and a plain object in the same shape.
		const spec = raw && typeof raw === 'object' ? card(raw) : fail('each card must be an object -- use the card() builder')
		const media = await resolveCardMedia(sock, spec)
		builtCards.push({
			header: {
				title: spec.title || '',
				subtitle: spec.subtitle || '',
				hasMediaAttachment: Boolean(media),
				...(media || {})
			},
			...(spec.body ? { body: { text: spec.body } } : {}),
			...(spec.footer ? { footer: { text: spec.footer } } : {}),
			...(spec.buttons && spec.buttons.length
				? { nativeFlowMessage: { buttons: spec.buttons, messageParamsJson: '' } }
				: {})
		})
	}

	const interactiveMessage = {
		carouselMessage: {
			cards: builtCards,
			messageVersion: 1,
			carouselCardType: resolvedType
		}
	}

	if (contextInfo && typeof contextInfo === 'object') {
		interactiveMessage.contextInfo = contextInfo
	}

	// No viewOnceMessage wrapper -- interactiveMessage goes at the top level.
	const messageContent = { interactiveMessage }

	// WhatsApp requires this additionalNodes stanza for the client to
	// recognize and render the message as interactive. Without it, the
	// message relays successfully with no error, but the recipient's client
	// silently ignores the interactive content.
	// NOTE: this node is copied from wolfbtns (native_flow buttons). A
	// carousel may want its own stanza type -- that is the first thing to
	// confirm against a real phone (see README "Live verification").
	const interactiveStanzaNodes = [
		{
			tag: 'biz',
			attrs: {},
			content: [
				{
					tag: 'interactive',
					attrs: { type: 'native_flow', v: '1' },
					content: [
						{ tag: 'native_flow', attrs: { v: '9', name: 'mixed' } }
					]
				}
			]
		}
	]

	const fullMessage = generateWAMessageFromContent(jid, messageContent, {
		quoted,
		userJid: sock.user?.id
	})

	await sock.relayMessage(jid, fullMessage.message, {
		messageId: fullMessage.key.id,
		additionalNodes: interactiveStanzaNodes
	})

	return fullMessage
}

/**
 * Read a carousel tap out of an incoming message. When the recipient taps a
 * button on a card, WhatsApp replies with a `templateButtonReplyMessage`
 * carrying which button (`selectedId`) and which card
 * (`selectedCarouselCardIndex`, 0-based) was tapped. Returns null when the
 * message is not a carousel tap. Accepts either the full WAMessage or its
 * inner message content.
 *
 * @param {import('wolfsocket').WAMessage|object} msg
 */
export function getCarouselTap(msg) {
	const inner = msg?.message || msg
	const tbr = inner?.templateButtonReplyMessage
	if (!tbr) {
		return null
	}
	return {
		selectedId: tbr.selectedId || null,
		selectedDisplayText: tbr.selectedDisplayText || null,
		selectedIndex: typeof tbr.selectedIndex === 'number' ? tbr.selectedIndex : null,
		selectedCarouselCardIndex: typeof tbr.selectedCarouselCardIndex === 'number' ? tbr.selectedCarouselCardIndex : null
	}
}

export default { sendCarousel, card, getCarouselTap, CAROUSEL_CARD_TYPES }
