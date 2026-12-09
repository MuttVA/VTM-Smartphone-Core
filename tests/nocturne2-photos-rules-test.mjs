// Nocturne Maps 1.6 photo and pin colour rules.  node tests/nocturne2-photos-rules-test.mjs
import assert from 'node:assert/strict'
import {
  normName, sameName, isUnnamed, photoKeyOf, setMatches, cleanPhoto, cleanSet, userPhotosFor, mergePhotos,
  commonsOk, commonsPhoto, commonsSearch, unsplashSized, cleanColors, colorFor, shade, inkOn
} from '../vtm-chronicle-phone-map/scripts/v2/photo-rules.js'

let n = 0
const t = (name, fn) => { fn(); n++; console.log(`ok  ${name}`) }

t('names compare loosely', () => {
  assert.equal(normName('The Mob Museum'), 'mob museum')
  assert.equal(normName('Caesars Palace Las Vegas'), 'caesars palace')
  assert.ok(sameName('Bellagio', 'Bellagio Las Vegas'))
  assert.ok(sameName("Caesar's Palace", 'Caesars Palace'))
  assert.ok(!sameName('Bar', 'Barbary Coast'))
  assert.ok(!sameName('', 'x'))
})

t('unnamed places', () => {
  assert.ok(isUnnamed({ name: 'Dropped pin' }))
  assert.ok(isUnnamed({ name: 'Near Fremont', category: 'Dropped pin' }))
  assert.ok(isUnnamed({ name: '3570 S Las Vegas Blvd', category: 'Address' }))
  assert.ok(!isUnnamed({ name: 'Bellagio', category: 'Hotel' }))
})

t('sets match a place by pin id, or by spot and name', () => {
  const bell = { name: 'Bellagio', lat: 36.1126, lng: -115.1767 }
  assert.ok(setMatches({ name: 'Bellagio', lat: 36.1128, lng: -115.1765 }, bell))
  assert.ok(!setMatches({ name: 'Bellagio', lat: 36.13, lng: -115.1765 }, bell), 'too far')
  assert.ok(!setMatches({ name: 'Bellagio Buffet', lat: 36.1126, lng: -115.1767 }, { ...bell, name: 'Buffet at Wynn' }))
  assert.ok(setMatches({ name: 'Old name', itemId: 'i1', lat: 0, lng: 0 }, { type: 'marker', id: 'i1', label: 'New name', lat: 36, lng: -115 }), 'renamed pin keeps photos')
  assert.ok(setMatches({ name: '', lat: 36.1, lng: -115.1 }, { name: 'Dropped pin', lat: 36.10005, lng: -115.1 }))
  assert.ok(!setMatches({ name: '', lat: 36.1, lng: -115.1 }, { name: 'Dropped pin', lat: 36.1005, lng: -115.1 }))
  assert.deepEqual(photoKeyOf({ itemId: 'x', name: 'A', lat: 1, lng: 2 }), { name: 'A', lat: 1, lng: 2, itemId: 'x' })
})

t('photos are made safe', () => {
  assert.equal(cleanPhoto({ id: 'a', src: 'javascript:alert(1)' }), null)
  assert.equal(cleanPhoto({ id: 'a', src: 'x" onerror="y' }), null)
  assert.equal(cleanPhoto({ id: 'a', src: 'data:text/html;base64,AAA' }), null)
  assert.ok(cleanPhoto({ id: 'a', src: 'data:image/jpeg;base64,AAA' }))
  assert.ok(cleanPhoto({ id: 'a', src: 'vtm-phone-photos/w/p.webp' }))
  const p = cleanPhoto({ id: 'a', src: 'https://x/y.jpg', page: 'http://x', source: 'evil', credit: '<b>Me</b>' })
  assert.equal(p.page, '')
  assert.equal(p.source, 'link')
  assert.equal(p.credit, 'bMe/b')
  assert.equal(cleanSet({ id: 's', list: [{ id: 'a', src: 'https://x/1.jpg' }, { src: 'https://x/2.jpg' }] }).list.length, 1)
})

t('people\'s photos: Storyteller first, newest first; hides', () => {
  const place = { name: 'Bellagio', lat: 36.1126, lng: -115.1767 }
  const sets = [
    { storeKey: 'u1', id: 's1', name: 'Bellagio', lat: 36.1126, lng: -115.1767, list: [{ id: 'a', src: 'https://x/a.jpg', at: 5 }, { id: 'b', src: 'https://x/b.jpg', at: 9 }], hide: ['c:1'] },
    { storeKey: 'gm', id: 's2', name: 'Bellagio', lat: 36.1126, lng: -115.1767, list: [{ id: 'g', src: 'https://x/g.jpg', at: 1 }], hide: ['c:2'] },
    { storeKey: 'u2', id: 's3', name: 'Wynn', lat: 36.1126, lng: -115.1767, list: [{ id: 'w', src: 'https://x/w.jpg', at: 1 }] }
  ]
  const u1 = userPhotosFor(sets, place, { me: 'u1' })
  assert.deepEqual(u1.photos.map(p => p.id), ['g', 'b', 'a'])
  assert.deepEqual([...u1.hidden].sort(), ['c:1', 'c:2'])
  assert.deepEqual([...userPhotosFor(sets, place, { me: 'u2' }).hidden], ['c:2'])
  const all = mergePhotos(u1.photos, [{ id: 'c:1', src: 'https://c/1.jpg' }, { id: 'c:3', src: 'https://c/3.jpg' }, { id: 'c:4', src: 'https://x/a.jpg' }], u1.hidden)
  assert.deepEqual(all.map(p => p.id), ['g', 'b', 'a', 'c:3'])
})

t('Commons pictures', () => {
  assert.ok(commonsOk('File:Bellagio at night.jpg', 'image/jpeg'))
  assert.ok(!commonsOk('File:Bellagio locator map.png'))
  assert.ok(!commonsOk('File:Logo.svg'))
  assert.ok(!commonsOk('File:Talk.ogg'))
  const page = { pageid: 7, title: 'File:Big.jpg', imageinfo: [{ url: 'https://u/o.jpg', thumburl: 'https://u/t/500px-Big.jpg', width: 5000, height: 3000, mime: 'image/jpeg', descriptionurl: 'https://commons.wikimedia.org/wiki/File:Big.jpg', extmetadata: { Artist: { value: '<a href="x">Ann &amp; Bo</a>' }, LicenseShortName: { value: 'CC0' } } }] }
  const p = commonsPhoto(page, { nearby: true })
  assert.equal(p.src, 'https://u/t/1280px-Big.jpg')
  assert.equal(p.thumb, 'https://u/t/500px-Big.jpg')
  assert.equal(p.credit, 'Ann & Bo · CC0 · Wikimedia Commons')
  assert.equal(p.nearby, true)
  page.imageinfo[0].width = 900
  assert.equal(commonsPhoto(page).src, 'https://u/o.jpg', 'a small original as it is')
  assert.equal(commonsSearch({ name: 'Caesar\'s "Palace" -x', lat: 36.1, lng: -115.2 }), 'nearcoord:600m,36.10000,-115.20000 Caesar s Palace x')
  assert.equal(commonsSearch({ name: '', lat: 1, lng: 2 }), '')
})

t('Unsplash re-cut', () => {
  const u = 'https://images.unsplash.com/photo-1?ixid=a&w=320&h=320&fit=crop&crop=faces,entropy&q=75&fm=jpg'
  assert.equal(unsplashSized(u, 800, 600), 'https://images.unsplash.com/photo-1?ixid=a&w=800&h=600&fit=crop&crop=entropy&q=80&fm=jpg')
  assert.equal(unsplashSized('https://x/y.jpg', 1, 1), 'https://x/y.jpg')
})

t('pin colours', () => {
  const slots = new Set(['haven', 'pick'])
  assert.deepEqual(cleanColors({ haven: '#AABBCC', pick: 'red', other: '#000000' }, slots), { haven: '#aabbcc' })
  assert.equal(colorFor('haven', { haven: '#111111' }, { haven: '#222222' }, '#333333'), '#111111')
  assert.equal(colorFor('haven', {}, { haven: '#222222' }, '#333333'), '#222222')
  assert.equal(colorFor('haven', {}, {}, '#333333'), '#333333')
  assert.equal(shade('#ffffff', 0.5), '#808080')
  assert.equal(inkOn('#ffffff'), '#202124')
  assert.equal(inkOn('#101010'), '#fff')
})

console.log(`\n${n} passed`)
