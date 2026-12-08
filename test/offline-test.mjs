// Offline test for wolfcarousel -- no phone, no socket connection.
// Builds carousel messages through a mock socket and checks the structure
// that would be relayed. Run: node test/offline-test.mjs
//
// NOTE: every card needs an image/video header (verified live 2026-12-08:
// text-only cards show as "unsupported message"). The fake imageMessage
// below stands in for a real uploaded one.

import { sendCarousel, card, getCarouselTap, CAROUSEL_CARD_TYPES } from '../index.js'

let passed = 0
let failed = 0

function check(name, ok, detail = '') {
	if (ok) {
		passed++
		console.log(`  PASS ${name}`)
	} else {
		failed++
		console.log(`  FAIL ${name}${detail ? ` -- ${detail}` : ''}`)
	}
}

function mockSock() {
	const captured = {}
	return {
		sock: {
			user: { id: '254700000000@s.whatsapp.net' },
			waUploadToServer: async () => {
				throw new Error('upload should not be called in the offline test')
			},
			relayMessage: async (jid, message, opts) => {
				captured.jid = jid
				captured.message = message
				captured.opts = opts
			}
		},
		captured
	}
}

const fakeImage = { mimetype: 'image/jpeg', fileSha256: Buffer.from('00', 'hex'), mediaKey: Buffer.from('00', 'hex'), directPath: '/fake.jpg' }

const replyBtn = (display_text, id) => ({
	name: 'quick_reply',
	buttonParamsJson: JSON.stringify({ display_text, id })
})
const urlBtn = (display_text, url) => ({
	name: 'cta_url',
	buttonParamsJson: JSON.stringify({ display_text, url, merchant_url: url })
})

// 1. Two cards with image headers + buttons
{
	const { sock, captured } = mockSock()
	const full = await sendCarousel(sock, '254711111111@s.whatsapp.net', {
		cards: [
			card({ imageMessage: fakeImage, title: 'Card one', body: 'First card body', footer: 'WOLF TECH', buttons: [replyBtn('Pick this', 'pick_one')] }),
			card({ imageMessage: fakeImage, title: 'Card two', body: 'Second card body', buttons: [urlBtn('Open site', 'https://wolvarex.com')] })
		]
	})
	const cm = captured.message?.interactiveMessage?.carouselMessage
	check('relay called for the right jid', captured.jid === '254711111111@s.whatsapp.net')
	check('carouselMessage present', Boolean(cm))
	check('two cards', cm?.cards?.length === 2, `got ${cm?.cards?.length}`)
	check('default card type is HSCROLL_CARDS (1)', cm?.carouselCardType === CAROUSEL_CARD_TYPES.HSCROLL_CARDS, `got ${cm?.carouselCardType}`)
	check('messageVersion is 1', cm?.messageVersion === 1)
	check('card 1 body', cm?.cards?.[0]?.body?.text === 'First card body')
	check('card 1 footer', cm?.cards?.[0]?.footer?.text === 'WOLF TECH')
	check('card 1 header has the imageMessage', cm?.cards?.[0]?.header?.imageMessage === fakeImage)
	check('card 1 header flags hasMediaAttachment', cm?.cards?.[0]?.header?.hasMediaAttachment === true)
	check('card 1 button is a native-flow quick reply', cm?.cards?.[0]?.nativeFlowMessage?.buttons?.[0]?.name === 'quick_reply')
	check('card 2 button is a url button', cm?.cards?.[1]?.nativeFlowMessage?.buttons?.[0]?.name === 'cta_url')
	check('additionalNodes stanza present', Array.isArray(captured.opts?.additionalNodes) && captured.opts.additionalNodes[0]?.tag === 'biz')
	check('messageId passed to relay', captured.opts?.messageId === full.key.id)
	check('returns the full message', full?.key?.remoteJid === '254711111111@s.whatsapp.net')
}

// 2. getCarouselTap reads the tapped card
{
	const tap = getCarouselTap({
		message: {
			templateButtonReplyMessage: {
				selectedId: 'pick_one',
				selectedDisplayText: 'Pick this',
				selectedIndex: 0,
				selectedCarouselCardIndex: 1
			}
		}
	})
	check('tap reads selectedId', tap?.selectedId === 'pick_one')
	check('tap reads selectedCarouselCardIndex', tap?.selectedCarouselCardIndex === 1)
	check('tap returns null for a plain text message', getCarouselTap({ message: { conversation: 'hi' } }) === null)
}

// 3. Validation errors
{
	const { sock } = mockSock()
	let threw = ''
	try { await sendCarousel(sock, '254711111111@s.whatsapp.net', { cards: [] }) } catch (e) { threw = e.message }
	check('empty cards throws', threw.includes('at least one card'), threw)
	threw = ''
	try {
		await sendCarousel(sock, '254711111111@s.whatsapp.net', {
			cards: Array.from({ length: 11 }, () => card({ imageMessage: fakeImage, body: 'card' }))
		})
	} catch (e) { threw = e.message }
	check('11 cards throws', threw.includes('at most 10'), threw)
	threw = ''
	try { card({ imageMessage: fakeImage, body: 'has text', buttons: [{ name: 'quick_reply' }] }) } catch (e) { threw = e.message }
	check('bad button shape throws', threw.includes('buttonParamsJson'), threw)
	threw = ''
	try { card({}) } catch (e) { threw = e.message }
	check('card without media throws', threw.includes('image or video header'), threw)
	threw = ''
	try { card({ body: 'text only, no media', title: 'No media' }) } catch (e) { threw = e.message }
	check('text-only card throws', threw.includes('image or video header'), threw)
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
