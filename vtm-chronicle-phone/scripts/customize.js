/**
 * VtM Chronicle Suite — Phone: built-in Customize app.
 * Lets each player set their own accent color and wallpaper. Registers
 * itself the same way an external app module would, just from inside the
 * phone module itself.
 */

const MODULE_ID = 'vtm-chronicle-phone'
const APP_ID = 'vtm-phone-customize'

Hooks.once('vtm-chronicle-phone.ready', (phone) => {
  async function renderCustomizeApp (contentEl) {
    const apps = [...phone.apps.values()]
      .sort((a, b) => a.order - b.order)
      .map(app => {
        const override = phone.getIconOverride(app.id)
        return {
          id: app.id,
          label: game.i18n.localize(app.label),
          icon: override?.icon || app.icon,
          color: override?.color || app.color,
          overrideIcon: override?.icon || ''
        }
      })

    const data = {
      ...phone.getCustomization(),
      lockPin: game.user.getFlag(MODULE_ID, 'lockPin') ?? '',
      apps
    }
    const html = await foundry.applications.handlebars.renderTemplate(
      `modules/${MODULE_ID}/templates/customize-app.hbs`,
      data
    )
    contentEl.innerHTML = html

    const colorInput = contentEl.querySelector('[name="accentColor"]')
    colorInput?.addEventListener('input', (event) => {
      phone.previewAccentColor(event.target.value)
    })
    colorInput?.addEventListener('change', (event) => {
      phone.setCustomization({ accentColor: event.target.value })
    })

    const wallpaperInput = contentEl.querySelector('[name="wallpaper"]')

    contentEl.querySelector('[data-action="browse-wallpaper"]')?.addEventListener('click', () => {
      const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
      const picker = new FilePickerImpl({
        type: 'image',
        current: wallpaperInput?.value ?? '',
        callback: async (path) => {
          await phone.setCustomization({ wallpaper: path })
          await renderCustomizeApp(contentEl)
        }
      })
      picker.render(true)
    })

    contentEl.querySelector('[data-action="clear-wallpaper"]')?.addEventListener('click', async () => {
      await phone.setCustomization({ wallpaper: '' })
      await renderCustomizeApp(contentEl)
    })

    const lockWallpaperInput = contentEl.querySelector('[name="lockWallpaper"]')

    contentEl.querySelector('[data-action="browse-lock-wallpaper"]')?.addEventListener('click', () => {
      const FilePickerImpl = foundry.applications?.apps?.FilePicker ?? FilePicker
      const picker = new FilePickerImpl({
        type: 'image',
        current: lockWallpaperInput?.value ?? '',
        callback: async (path) => {
          await phone.setCustomization({ lockWallpaper: path })
          await renderCustomizeApp(contentEl)
        }
      })
      picker.render(true)
    })

    contentEl.querySelector('[data-action="clear-lock-wallpaper"]')?.addEventListener('click', async () => {
      await phone.setCustomization({ lockWallpaper: '' })
      await renderCustomizeApp(contentEl)
    })

    contentEl.querySelector('[data-action="reset-customization"]')?.addEventListener('click', async () => {
      await phone.resetCustomization()
      await renderCustomizeApp(contentEl)
    })

    contentEl.querySelector('[data-action="save-pin"]')?.addEventListener('click', async () => {
      const value = (contentEl.querySelector('[name="lockPin"]')?.value ?? '').trim()
      if (!/^\d{4}$/.test(value)) {
        ui.notifications.warn(game.i18n.localize(`${MODULE_ID}.warnings.InvalidPin`))
        return
      }
      await game.user.setFlag(MODULE_ID, 'lockPin', value)
      ui.notifications.info(game.i18n.localize(`${MODULE_ID}.info.PinSaved`))
    })

    contentEl.querySelector('[data-action="clear-pin"]')?.addEventListener('click', async () => {
      await game.user.unsetFlag(MODULE_ID, 'lockPin')
      await renderCustomizeApp(contentEl)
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
        })
        await renderCustomizeApp(contentEl)
      })
    })

    contentEl.querySelectorAll('[data-action="reset-icon"]').forEach(button => {
      button.addEventListener('click', async (event) => {
        await phone.resetIconOverride(event.currentTarget.dataset.appId)
        await renderCustomizeApp(contentEl)
      })
    })

    contentEl.querySelector('[data-action="reset-layout"]')?.addEventListener('click', async () => {
      await phone.resetIconLayout()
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
