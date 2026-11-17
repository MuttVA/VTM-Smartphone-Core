/**
 * VtM Chronicle Suite — Phone: built-in Customize app.
 * Lets each player — and, inside an NPC Phone, the GM on that NPC's
 * behalf — set their own accent color, wallpaper, icon layout, and lock
 * PIN. Registers itself the same way an external app module would, just
 * from inside the phone module itself. The GM's own Player Phones/NPC
 * Phones management lives in the GM Panel (see phone.js), not here — the
 * GM's own main phone doesn't route through Customize at all anymore.
 */

import { WALLPAPERS, FINISHES, ICON_STYLES, wallpaperBackground, wallpaperLabel } from './device.js'

const MODULE_ID = 'vtm-chronicle-phone'
const APP_ID = 'vtm-phone-customize'
// Matches the phone frame's own proportions (see phone.js), so a cropped
// wallpaper fills the screen the same way it'll actually be seen.
const WALLPAPER_ASPECT = 300 / 640
// Swatch colors for the Finish chips (the real rims live in device.css).
const FINISH_DOTS = {
  graphite: 'linear-gradient(145deg, #6b6b70, #1c1c1f)',
  silver: 'linear-gradient(145deg, #fbfbfd, #85858e)',
  gold: 'linear-gradient(145deg, #f8e2b6, #86672f)',
  crimson: 'linear-gradient(145deg, #c04456, #2c0710)',
  midnight: 'linear-gradient(145deg, #4a5c88, #090d1a)',
  cracked: 'linear-gradient(145deg, #6b6b70, #1c1c1f)'
}

/** Gallery entries: the built-ins, plus the player's own image if they set one. */
function gallery (current, { includeCustom = '' } = {}) {
  const entries = Object.entries(WALLPAPERS).map(([id, paper]) => ({
    value: `builtin:${id}`, label: paper.label, bg: paper.css()
  }))
  if (includeCustom && !includeCustom.startsWith('builtin:')) {
    entries.unshift({ value: includeCustom, label: 'Your image', bg: wallpaperBackground(includeCustom) })
  }
  return entries.map(e => ({ ...e, selected: e.value === current }))
}

function fileName (path) {
  if (!path) return ''
  return decodeURIComponent(path.split('/').pop())
}

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  async function renderCustomizeApp (contentEl, context) {
    const { user, actor, isNpcPhone } = context
    // Whose flags customization (wallpaper, accent color, icon layout/
    // overrides, lock PIN) reads and writes. Normally the viewing user —
    // but inside a GM's NPC Phone, context.user is still the GM's own
    // account (npc phones don't have their own User), so editing colors
    // there would otherwise silently re-theme the GM's own main phone.
    // Actor documents support getFlag/setFlag exactly like User does, so
    // scoping to the NPC itself keeps every NPC phone's look independent.
    const identity = isNpcPhone ? actor : user

    const pinnedActor = isNpcPhone ? actor : null
    const apps = [...phone.apps.values()]
      .sort((a, b) => a.order - b.order)
      .map(app => {
        const override = phone.getIconOverride(app.id, identity)
        const resolved = phone.resolveAppDisplay(app, user, pinnedActor)
        return {
          id: app.id,
          label: resolved.label,
          icon: override?.icon || resolved.icon,
          color: override?.color || resolved.color,
          overrideIcon: override?.icon || ''
        }
      })

    // True only when this is literally the device you're using right now —
    // false inside a GM's "View Player Phone" or "NPC Phone" window, where
    // there's no draggable toggle button to reposition. Always false for
    // the GM's own account, since the GM's own main phone doesn't route
    // through Customize at all (see the GM Panel in phone.js instead).
    const isOwnPhone = !isNpcPhone && user.id === game.user.id && !game.user.isGM

    const customization = phone.getCustomization(identity)
    const data = {
      ...customization,
      wallpaperName: wallpaperLabel(customization.wallpaper),
      lockWallpaperName: wallpaperLabel(customization.lockWallpaper),
      homeGallery: gallery(customization.wallpaper || 'builtin:nocturne', { includeCustom: customization.wallpaper }),
      lockGallery: gallery(customization.lockWallpaper, { includeCustom: customization.lockWallpaper }),
      finishes: Object.entries(FINISHES).map(([id, f]) => ({ id, label: f.label, dot: FINISH_DOTS[id], selected: id === (customization.finish || 'graphite') })),
      iconStyles: Object.entries(ICON_STYLES).map(([id, st]) => ({ id, label: st.label, selected: id === (customization.iconStyle || 'default') })),
      ringtoneName: fileName(customization.ringtone),
      textToneName: fileName(customization.textTone),
      showRingtone: !!game.modules.get('vtm-chronicle-phone-calls')?.active,
      showTextTone: !!game.modules.get('vtm-chronicle-phone-messages')?.active,
      lockPin: identity.getFlag(MODULE_ID, 'lockPin') ?? '',
      apps,
      isOwnPhone,
      isNpcPhone,
      npcName: isNpcPhone ? actor?.name : null
    }
    const html = await foundry.applications.handlebars.renderTemplate(
      `modules/${MODULE_ID}/templates/customize-app.hbs`,
      data
    )
    contentEl.innerHTML = html

    // After saving an NPC's customization, re-theme that specific NPC
    // Phone frame directly — it isn't one of the elements
    // applyCustomization()/setCustomization() know how to re-theme
    // themselves, since those only ever touch the GM's own toggle/main/
    // pop-out.
    const reapplyIfNpc = () => { if (isNpcPhone && actor) phone.applyNpcCustomization(actor.id) }

    const colorInput = contentEl.querySelector('[name="accentColor"]')
    colorInput?.addEventListener('input', (event) => {
      // Only live-preview on the DOM if this is the viewer's own actual
      // phone — previewing here would otherwise touch the GM's own toggle/
      // frame while editing a player's or an NPC's colors instead.
      if (!isNpcPhone && user.id === game.user.id) phone.previewAccentColor(event.target.value)
    })
    colorInput?.addEventListener('change', async (event) => {
      await phone.setCustomization({ accentColor: event.target.value }, identity)
      reapplyIfNpc()
    })

    const wallpaperInput = contentEl.querySelector('[name="wallpaper"]')

    // One-tap pickers: finish, icon style, and the built-in wallpapers.
    const pickers = {
      'set-finish': 'finish',
      'set-icon-style': 'iconStyle',
      'pick-wallpaper': 'wallpaper',
      'pick-lock-wallpaper': 'lockWallpaper'
    }
    for (const [action, key] of Object.entries(pickers)) {
      contentEl.querySelectorAll(`[data-action="${action}"]`).forEach(button => {
        button.addEventListener('click', async () => {
          // Tapping the selected lock wallpaper again goes back to "same as home".
          let value = button.dataset.value
          if (key === 'lockWallpaper' && button.classList.contains('is-selected')) value = ''
          const scroll = contentEl.closest('.vtm-phone-screen')?.scrollTop
          await phone.setCustomization({ [key]: value }, identity)
          reapplyIfNpc()
          await renderCustomizeApp(contentEl, context)
          const screen = contentEl.closest('.vtm-phone-screen')
          if (screen && scroll != null) screen.scrollTop = scroll
        })
      })
    }

    contentEl.querySelector('[data-action="browse-wallpaper"]')?.addEventListener('click', () => {
      const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
      const picker = new FilePickerImpl({
        type: 'image',
        current: (customization.wallpaper || '').startsWith('builtin:') ? '' : (customization.wallpaper || ''),
        callback: async (path) => {
          const cropped = await phone.openImageCropper(path, { aspectRatio: WALLPAPER_ASPECT, shape: 'rect', outputWidth: 480 })
          if (!cropped) return
          await phone.setCustomization({ wallpaper: cropped }, identity)
          reapplyIfNpc()
          await renderCustomizeApp(contentEl, context)
        }
      })
      picker.render(true)
    })

    contentEl.querySelector('[data-action="clear-wallpaper"]')?.addEventListener('click', async () => {
      await phone.setCustomization({ wallpaper: '' }, identity)
      reapplyIfNpc()
      await renderCustomizeApp(contentEl, context)
    })

    const lockWallpaperInput = contentEl.querySelector('[name="lockWallpaper"]')

    contentEl.querySelector('[data-action="browse-lock-wallpaper"]')?.addEventListener('click', () => {
      const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
      const picker = new FilePickerImpl({
        type: 'image',
        current: (customization.lockWallpaper || '').startsWith('builtin:') ? '' : (customization.lockWallpaper || ''),
        callback: async (path) => {
          const cropped = await phone.openImageCropper(path, { aspectRatio: WALLPAPER_ASPECT, shape: 'rect', outputWidth: 480 })
          if (!cropped) return
          await phone.setCustomization({ lockWallpaper: cropped }, identity)
          await renderCustomizeApp(contentEl, context)
        }
      })
      picker.render(true)
    })

    contentEl.querySelector('[data-action="clear-lock-wallpaper"]')?.addEventListener('click', async () => {
      await phone.setCustomization({ lockWallpaper: '' }, identity)
      await renderCustomizeApp(contentEl, context)
    })

    contentEl.querySelector('[data-action="browse-ringtone"]')?.addEventListener('click', () => {
      const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
      const picker = new FilePickerImpl({
        type: 'audio',
        current: customization.ringtone ?? '',
        callback: async (path) => {
          await phone.setCustomization({ ringtone: path }, identity)
          await renderCustomizeApp(contentEl, context)
        }
      })
      picker.render(true)
    })

    contentEl.querySelector('[data-action="clear-ringtone"]')?.addEventListener('click', async () => {
      await phone.setCustomization({ ringtone: '' }, identity)
      await renderCustomizeApp(contentEl, context)
    })

    contentEl.querySelector('[data-action="preview-ringtone"]')?.addEventListener('click', () => {
      if (!customization.ringtone) return
      const audio = new Audio(customization.ringtone)
      audio.volume = phone.getInterfaceVolume()
      audio.play().catch(err => console.warn(`${MODULE_ID} | Could not preview ringtone`, err))
    })

    contentEl.querySelector('[data-action="browse-text-tone"]')?.addEventListener('click', () => {
      const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
      const picker = new FilePickerImpl({
        type: 'audio',
        current: customization.textTone ?? '',
        callback: async (path) => {
          await phone.setCustomization({ textTone: path }, identity)
          await renderCustomizeApp(contentEl, context)
        }
      })
      picker.render(true)
    })

    contentEl.querySelector('[data-action="clear-text-tone"]')?.addEventListener('click', async () => {
      await phone.setCustomization({ textTone: '' }, identity)
      await renderCustomizeApp(contentEl, context)
    })

    contentEl.querySelector('[data-action="preview-text-tone"]')?.addEventListener('click', () => {
      if (!customization.textTone) return
      const audio = new Audio(customization.textTone)
      audio.volume = phone.getInterfaceVolume()
      audio.play().catch(err => console.warn(`${MODULE_ID} | Could not preview text tone`, err))
    })

    contentEl.querySelector('[data-action="reset-customization"]')?.addEventListener('click', async () => {
      await phone.resetCustomization(identity)
      reapplyIfNpc()
      await renderCustomizeApp(contentEl, context)
    })

    contentEl.querySelector('[data-action="save-pin"]')?.addEventListener('click', async () => {
      const value = (contentEl.querySelector('[name="lockPin"]')?.value ?? '').trim()
      if (!/^\d{4}$/.test(value)) {
        ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.InvalidPin`))
        return
      }
      await identity.setFlag(MODULE_ID, 'lockPin', value)
      ui.notifications.info(game.i18n.localize(`${MODULE_ID}.info.PinSaved`))
    })

    contentEl.querySelector('[data-action="clear-pin"]')?.addEventListener('click', async () => {
      await identity.unsetFlag(MODULE_ID, 'lockPin')
      await renderCustomizeApp(contentEl, context)
    })

    contentEl.querySelector('[data-action="reset-position"]')?.addEventListener('click', async () => {
      await phone.resetPosition()
    })

    contentEl.querySelectorAll('[data-action="edit-icon"]').forEach(button => {
      button.addEventListener('click', (event) => {
        const appId = event.currentTarget.dataset.appId
        contentEl.querySelector(`.vtm-icon-edit[data-edit-app-id="${appId}"]`)?.classList.toggle('hidden')
      })
    })

    contentEl.querySelectorAll('[data-action="save-icon"]').forEach(button => {
      button.addEventListener('click', async (event) => {
        const appId = event.currentTarget.dataset.appId
        const panel = contentEl.querySelector(`.vtm-icon-edit[data-edit-app-id="${appId}"]`)
        const iconClass = panel?.querySelector('.vtm-icon-edit-class')?.value.trim()
        const color = panel?.querySelector('.vtm-icon-edit-color')?.value
        await phone.setIconOverride(appId, {
          ...(iconClass ? { icon: iconClass } : {}),
          ...(color ? { color } : {})
        }, identity)
        await renderCustomizeApp(contentEl, context)
      })
    })

    contentEl.querySelectorAll('[data-action="reset-icon"]').forEach(button => {
      button.addEventListener('click', async (event) => {
        await phone.resetIconOverride(event.currentTarget.dataset.appId, identity)
        await renderCustomizeApp(contentEl, context)
      })
    })

    contentEl.querySelector('[data-action="reset-layout"]')?.addEventListener('click', async () => {
      await phone.resetIconLayout(identity)
      ui.notifications.info(game.i18n.localize(`${MODULE_ID}.info.LayoutReset`))
    })
  }

  phone.registerApp({
    id: APP_ID,
    label: `${MODULE_ID}.CustomizeLabel`,
    icon: 'fa-solid fa-gear',
    order: 999,
    color: '#5a5a5e',
    render: renderCustomizeApp
  })

  console.log(`${MODULE_ID} | Customize app registered`)
})
