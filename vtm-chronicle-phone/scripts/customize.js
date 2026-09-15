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
    const data = {
      ...phone.getCustomization(),
      lockPin: game.user.getFlag(MODULE_ID, 'lockPin') ?? ''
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
