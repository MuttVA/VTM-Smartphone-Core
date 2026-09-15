/**
 * VtM Chronicle Suite — Phone: built-in Customize app.
 * Lets each player set their own accent color and wallpaper. Registers
 * itself the same way an external app module would, just from inside the
 * phone module itself. Also gives the GM a "Player Phones" list to open
 * any player's phone in its own window (see phone.viewPlayerPhone()).
 */

const MODULE_ID = 'vtm-chronicle-phone'
const APP_ID = 'vtm-phone-customize'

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

    const apps = [...phone.apps.values()]
      .sort((a, b) => a.order - b.order)
      .map(app => {
        const override = phone.getIconOverride(app.id, identity)
        return {
          id: app.id,
          label: game.i18n.localize(app.label),
          icon: override?.icon || app.icon,
          color: override?.color || app.color,
          overrideIcon: override?.icon || ''
        }
      })

    // True only when this is literally the device you're using right now —
    // false inside a GM's "View Player Phone" or "NPC Phone" window, where
    // there's no draggable toggle button to reposition.
    const isOwnPhone = !isNpcPhone && user.id === game.user.id
    // The GM's own "Player Phones"/"NPC Phones" lists — not shown while the
    // GM is already inside one of those windows (no nested switching).
    const isOwnGmView = game.user.isGM && isOwnPhone
    const players = isOwnGmView
      ? game.users.filter(u => !u.isGM).map(u => {
        const character = u.character
        const name = character?.name ?? u.name
        return { id: u.id, name, img: character?.img ?? null, initial: name.charAt(0).toUpperCase() }
      })
      : []
    // Any Actor not already claimed as a player's own character — the GM
    // can open a full phone "as" any of these to text players as that NPC.
    const playerActorIds = new Set(game.users.filter(u => !u.isGM && u.character).map(u => u.character.id))
    const npcs = isOwnGmView
      ? game.actors
        .filter(a => !playerActorIds.has(a.id))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map(a => ({ id: a.id, name: a.name, img: a.img, initial: a.name.charAt(0).toUpperCase() }))
      : []

    const data = {
      ...phone.getCustomization(identity),
      lockPin: identity.getFlag(MODULE_ID, 'lockPin') ?? '',
      apps,
      isOwnPhone,
      isOwnGmView,
      isNpcPhone,
      npcName: isNpcPhone ? actor?.name : null,
      players,
      npcs
    }
    const html = await foundry.applications.handlebars.renderTemplate(
      `modules/${MODULE_ID}/templates/customize-app.hbs`,
      data
    )
    contentEl.innerHTML = html

    const colorInput = contentEl.querySelector('[name="accentColor"]')
    colorInput?.addEventListener('input', (event) => {
      // Only live-preview on the DOM if this is the viewer's own actual
      // phone — previewing here would otherwise touch the GM's own toggle/
      // frame while editing a player's or an NPC's colors instead.
      if (!isNpcPhone && user.id === game.user.id) phone.previewAccentColor(event.target.value)
    })
    colorInput?.addEventListener('change', (event) => {
      phone.setCustomization({ accentColor: event.target.value }, identity)
    })

    const wallpaperInput = contentEl.querySelector('[name="wallpaper"]')

    contentEl.querySelector('[data-action="browse-wallpaper"]')?.addEventListener('click', () => {
      const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
      const picker = new FilePickerImpl({
        type: 'image',
        current: wallpaperInput?.value ?? '',
        callback: async (path) => {
          await phone.setCustomization({ wallpaper: path }, identity)
          await renderCustomizeApp(contentEl, context)
        }
      })
      picker.render(true)
    })

    contentEl.querySelector('[data-action="clear-wallpaper"]')?.addEventListener('click', async () => {
      await phone.setCustomization({ wallpaper: '' }, identity)
      await renderCustomizeApp(contentEl, context)
    })

    const lockWallpaperInput = contentEl.querySelector('[name="lockWallpaper"]')

    contentEl.querySelector('[data-action="browse-lock-wallpaper"]')?.addEventListener('click', () => {
      const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
      const picker = new FilePickerImpl({
        type: 'image',
        current: lockWallpaperInput?.value ?? '',
        callback: async (path) => {
          await phone.setCustomization({ lockWallpaper: path }, identity)
          await renderCustomizeApp(contentEl, context)
        }
      })
      picker.render(true)
    })

    contentEl.querySelector('[data-action="clear-lock-wallpaper"]')?.addEventListener('click', async () => {
      await phone.setCustomization({ lockWallpaper: '' }, identity)
      await renderCustomizeApp(contentEl, context)
    })

    contentEl.querySelector('[data-action="reset-customization"]')?.addEventListener('click', async () => {
      await phone.resetCustomization(identity)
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

    contentEl.querySelectorAll('[data-action="view-player-phone"]').forEach(button => {
      button.addEventListener('click', () => {
        phone.viewPlayerPhone(button.dataset.userId)
      })
    })

    contentEl.querySelectorAll('[data-action="open-npc-phone"]').forEach(button => {
      button.addEventListener('click', () => {
        phone.openNpcPhone(button.dataset.actorId)
      })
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
