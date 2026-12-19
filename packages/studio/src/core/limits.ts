import { isV2 } from "./message"
import type { CollapsibleItem, Component, DesignerDoc, Issue, MediaItem, MessagePayload, ModalPayload } from "./types"

export const LIMITS = {
  content: 2000,
  embeds: 10,
  embedTotal: 6000,
  title: 256,
  description: 4096,
  fields: 25,
  fieldName: 256,
  fieldValue: 1024,
  footer: 2048,
  author: 256,
  rows: 5,
  rowButtons: 5,
  customId: 100,
  label: 80,
  options: 25,
  optionText: 100,
  placeholder: 150,
  v2Text: 4000,
  v2Components: 40,
  sectionTexts: 3,
  galleryItems: 10,
  collapsibleItems: 10,
  collapsibleText: 100,
  menuGroups: 8,
  menuItems: 8,
  menuDescription: 100,
  menuUrl: 512,
  mediaDescription: 1024,
  modalTitle: 45,
  modalComponents: 5,
  modalLabel: 45,
  modalDescription: 100,
  textInputPlaceholder: 100,
  textInputLength: 4000,
} as const

const len = (s: string | undefined) => (s ? [...s].length : 0)
const SELECTS = [3, 5, 6, 7, 8]
const V2_TOP = [1, 9, 10, 12, 13, 14, 17, 24]
const CONTAINER_CHILDREN = [1, 9, 10, 12, 13, 14, 24]
const COLLAPSIBLE_CHILDREN = [1, 9, 10, 12, 13, 14]

class Checker {
  issues: Issue[] = []
  ids = new Map<string, string>()

  add(path: string, message: string) {
    this.issues.push({ path, message })
  }

  max(path: string, what: string, value: string | undefined, limit: number) {
    const n = len(value)
    if (n > limit) this.add(path, `${what} is ${n} characters, the limit is ${limit}`)
    return n
  }

  required(path: string, what: string, value: string | undefined) {
    if (!value) this.add(path, `${what} is required`)
  }

  customId(path: string, id: string | undefined) {
    this.required(`${path}.custom_id`, "Custom ID", id)
    if (!id) return
    this.max(`${path}.custom_id`, "Custom ID", id, LIMITS.customId)
    const first = this.ids.get(id)
    if (first) this.add(`${path}.custom_id`, `Custom ID "${id}" is already used by ${first}`)
    else this.ids.set(id, path)
  }

  button(c: Component, path: string) {
    const style = c.style ?? 0
    if (style < 1 || style > 6) return this.add(`${path}.style`, "Button style must be 1 to 6")
    if (style === 5) this.required(`${path}.url`, "Link button URL", c.url)
    else if (style === 6) this.required(`${path}.sku_id`, "Premium button SKU ID", c.sku_id)
    else this.customId(path, c.custom_id)
    if (style !== 6) {
      if (!c.label && !c.emoji) this.add(path, "A button needs a label or an emoji")
      this.max(`${path}.label`, "Button label", c.label, LIMITS.label)
    }
  }

  select(c: Component, path: string) {
    this.customId(path, c.custom_id)
    this.max(`${path}.placeholder`, "Placeholder", c.placeholder, LIMITS.placeholder)
    const min = c.min_values
    const max = c.max_values
    if (min !== undefined && (min < 0 || min > 25)) this.add(`${path}.min_values`, "Minimum values must be 0 to 25")
    if (max !== undefined && (max < 1 || max > 25)) this.add(`${path}.max_values`, "Maximum values must be 1 to 25")
    if (min !== undefined && max !== undefined && min > max)
      this.add(`${path}.min_values`, "Minimum values is more than maximum values")
    if (c.type === 3 || c.type === 21 || c.type === 22) {
      const options = c.options ?? []
      if (options.length === 0) this.add(`${path}.options`, "Add at least one option")
      if (options.length > LIMITS.options)
        this.add(`${path}.options`, `${options.length} options, the limit is ${LIMITS.options}`)
      if (c.type === 3 && max !== undefined && max > options.length)
        this.add(`${path}.max_values`, "Maximum values is more than the number of options")
      const values = new Set<string>()
      options.forEach((o, i) => {
        const at = `${path}.options[${i}]`
        this.required(`${at}.label`, "Option label", o.label)
        this.required(`${at}.value`, "Option value", o.value)
        this.max(`${at}.label`, "Option label", o.label, LIMITS.optionText)
        this.max(`${at}.value`, "Option value", o.value, LIMITS.optionText)
        this.max(`${at}.description`, "Option description", o.description, LIMITS.optionText)
        if (values.has(o.value)) this.add(`${at}.value`, `Option value "${o.value}" is used twice`)
        values.add(o.value)
      })
    }
  }

  row(c: Component, path: string) {
    const kids = c.components ?? []
    if (kids.length === 0) return this.add(path, "Action row is empty, add a button or a select menu")
    if (kids.some((k) => SELECTS.includes(k.type)) && kids.length > 1)
      this.add(path, "A select menu needs an action row of its own")
    if (kids.length > LIMITS.rowButtons)
      this.add(path, `Action row has ${kids.length} buttons, the limit is ${LIMITS.rowButtons}`)
    kids.forEach((k, i) => {
      const at = `${path}.components[${i}]`
      if (k.type === 2) this.button(k, at)
      else if (k.type === 25) this.menu(k, at)
      else if (SELECTS.includes(k.type)) this.select(k, at)
      else this.add(at, `Component type ${k.type} cannot go in an action row`)
    })
  }

  menu(c: Component, path: string) {
    const groups = c.groups ?? []
    if (groups.length < 1 || groups.length > LIMITS.menuGroups)
      this.add(`${path}.groups`, `An overflow menu needs 1 to ${LIMITS.menuGroups} groups`)
    const total = groups.reduce((n, g) => n + (g.components?.length ?? 0), 0)
    if (total < 1 || total > LIMITS.menuItems)
      this.add(`${path}.groups`, `An overflow menu needs 1 to ${LIMITS.menuItems} items, it has ${total}`)
    groups.forEach((g, i) => {
      const at = `${path}.groups[${i}]`
      this.max(`${at}.label`, "Group label", g.label, LIMITS.label)
      ;(g.components ?? []).forEach((m, j) => {
        const mat = `${at}.components[${j}]`
        if (m.type !== 26) {
          this.add(mat, `Component type ${m.type} cannot go in an overflow menu`)
          return
        }
        const style = m.style ?? 1
        if (style < 1 || style > 3) this.add(`${mat}.style`, "Menu item style must be 1 to 3")
        this.required(`${mat}.label`, "Menu item label", m.label)
        this.max(`${mat}.label`, "Menu item label", m.label, LIMITS.label)
        this.max(`${mat}.description`, "Menu item description", m.description, LIMITS.menuDescription)
        if (style === 3) {
          this.required(`${mat}.url`, "Link menu item URL", m.url)
          this.max(`${mat}.url`, "URL", m.url, LIMITS.menuUrl)
          if (m.custom_id) this.add(`${mat}.custom_id`, "A link menu item cannot have a custom ID")
        } else {
          this.customId(mat, m.custom_id)
          if (m.url) this.add(`${mat}.url`, "Only a link menu item can have a URL")
        }
      })
    })
  }

  media(url: string | undefined, description: string | undefined, path: string) {
    this.required(`${path}.media.url`, "Media URL", url)
    this.max(`${path}.description`, "Media description", description, LIMITS.mediaDescription)
  }

  v2(c: Component, path: string, allowed: number[]): number {
    if (!allowed.includes(c.type)) this.add(path, `Component type ${c.type} is not allowed here`)
    switch (c.type) {
      case 1:
        this.row(c, path)
        return 0
      case 9: {
        const kids = c.components ?? []
        if (kids.length < 1 || kids.length > LIMITS.sectionTexts)
          this.add(path, `A section needs 1 to ${LIMITS.sectionTexts} text displays`)
        let text = 0
        kids.forEach((k, i) => {
          text += this.v2(k, `${path}.components[${i}]`, [10])
        })
        const acc = c.accessory
        if (!acc) this.add(`${path}.accessory`, "A section needs a thumbnail, a button or an overflow menu")
        else if (acc.type === 11) {
          this.media(acc.media?.url, acc.description, `${path}.accessory`)
          if (acc.size !== undefined && ![0, 1, 2, 3, 4].includes(acc.size))
            this.add(`${path}.accessory.size`, "Thumbnail size must be 0 to 4")
        } else if (acc.type === 2) this.button(acc, `${path}.accessory`)
        else if (acc.type === 25) this.menu(acc, `${path}.accessory`)
        else this.add(`${path}.accessory`, "Accessory must be a thumbnail, a button or an overflow menu")
        return text
      }
      case 10:
        this.required(`${path}.content`, "Text", c.content)
        return len(c.content)
      case 12: {
        const items = (c.items ?? []) as MediaItem[]
        if (items.length < 1 || items.length > LIMITS.galleryItems)
          this.add(`${path}.items`, `A media gallery needs 1 to ${LIMITS.galleryItems} items`)
        items.forEach((m, i) => {
          this.media(m.media?.url, m.description, `${path}.items[${i}]`)
        })
        return 0
      }
      case 13:
        if (!c.file?.url?.startsWith("attachment://"))
          this.add(`${path}.file.url`, "A file component needs an attachment:// URL")
        return 0
      case 14:
        if (c.spacing !== undefined && c.spacing !== 1 && c.spacing !== 2)
          this.add(`${path}.spacing`, "Separator spacing must be 1 (small) or 2 (large)")
        return 0
      case 17: {
        let text = 0
        ;(c.components ?? []).forEach((k, i) => {
          text += this.v2(k, `${path}.components[${i}]`, CONTAINER_CHILDREN)
        })
        if (!c.components?.length) this.add(path, "Container is empty")
        return text
      }
      case 24: {
        const items = (c.items ?? []) as CollapsibleItem[]
        if (items.length < 1 || items.length > LIMITS.collapsibleItems)
          this.add(`${path}.items`, `A collapsible needs 1 to ${LIMITS.collapsibleItems} items`)
        let text = 0
        items.forEach((it, i) => {
          const at = `${path}.items[${i}]`
          this.required(`${at}.label`, "Item label", it.label)
          this.max(`${at}.label`, "Item label", it.label, LIMITS.collapsibleText)
          this.max(`${at}.description`, "Item description", it.description, LIMITS.collapsibleText)
          const kids = it.components ?? []
          if (!kids.length) this.add(at, "A collapsible item needs at least one component")
          kids.forEach((k, j) => {
            text += this.v2(k, `${at}.components[${j}]`, COLLAPSIBLE_CHILDREN)
          })
        })
        return text
      }
      default:
        return 0
    }
  }

  message(m: MessagePayload) {
    const content = this.max("content", "Content", m.content, LIMITS.content)
    const embeds = m.embeds ?? []
    const components = m.components ?? []
    if (isV2(m)) {
      if (content) this.add("content", "A Components V2 message cannot have content, use a text display")
      if (embeds.length) this.add("embeds", "A Components V2 message cannot have embeds, use a container")
      const total = countComponents(components)
      if (total > LIMITS.v2Components)
        this.add("components", `${total} components, the limit is ${LIMITS.v2Components}`)
      let text = 0
      components.forEach((c, i) => {
        text += this.v2(c, `components[${i}]`, V2_TOP)
      })
      if (text > LIMITS.v2Text)
        this.add("components", `Text displays have ${text} characters, the limit is ${LIMITS.v2Text}`)
      if (!components.length) this.add("components", "Add at least one component")
      return
    }
    if (embeds.length > LIMITS.embeds) this.add("embeds", `${embeds.length} embeds, the limit is ${LIMITS.embeds}`)
    let total = 0
    embeds.forEach((e, i) => {
      const at = `embeds[${i}]`
      total += this.max(`${at}.title`, "Title", e.title, LIMITS.title)
      total += this.max(`${at}.description`, "Description", e.description, LIMITS.description)
      total += this.max(`${at}.footer.text`, "Footer", e.footer?.text, LIMITS.footer)
      total += this.max(`${at}.author.name`, "Author name", e.author?.name, LIMITS.author)
      if (e.color !== undefined && (e.color < 0 || e.color > 0xffffff || !Number.isInteger(e.color)))
        this.add(`${at}.color`, "Color must be a whole number from 0 to 16777215")
      if (e.timestamp && Number.isNaN(Date.parse(e.timestamp))) this.add(`${at}.timestamp`, "Timestamp is not a date")
      const fields = e.fields ?? []
      if (fields.length > LIMITS.fields)
        this.add(`${at}.fields`, `${fields.length} fields, the limit is ${LIMITS.fields}`)
      fields.forEach((f, j) => {
        const fat = `${at}.fields[${j}]`
        this.required(`${fat}.name`, "Field name", f.name)
        this.required(`${fat}.value`, "Field value", f.value)
        total += this.max(`${fat}.name`, "Field name", f.name, LIMITS.fieldName)
        total += this.max(`${fat}.value`, "Field value", f.value, LIMITS.fieldValue)
      })
      const empty =
        !e.title && !e.description && !e.footer?.text && !e.author?.name && !fields.length && !e.image && !e.thumbnail
      if (empty) this.add(at, "Embed is empty")
    })
    if (total > LIMITS.embedTotal)
      this.add("embeds", `Embeds have ${total} characters together, the limit is ${LIMITS.embedTotal}`)
    if (components.length > LIMITS.rows)
      this.add("components", `${components.length} action rows, the limit is ${LIMITS.rows}`)
    components.forEach((c, i) => {
      if (c.type !== 1) this.add(`components[${i}]`, "Only action rows can be top level without Components V2")
      else this.row(c, `components[${i}]`)
    })
    if (!m.content?.trim() && !embeds.length && !components.length) this.add("", "The message is empty")
  }

  modal(m: ModalPayload) {
    this.required("custom_id", "Custom ID", m.custom_id)
    this.max("custom_id", "Custom ID", m.custom_id, LIMITS.customId)
    if (m.custom_id) this.ids.set(m.custom_id, "the modal")
    this.required("title", "Title", m.title)
    this.max("title", "Title", m.title, LIMITS.modalTitle)
    const list = m.components
    if (list.length < 1 || list.length > LIMITS.modalComponents)
      this.add("components", `A modal needs 1 to ${LIMITS.modalComponents} components`)
    for (const [i, c] of list.entries()) {
      const at = `components[${i}]`
      if (c.type === 10) {
        this.required(`${at}.content`, "Text", c.content)
        continue
      }
      if (c.type !== 18) {
        this.add(at, "Modal components must be labels or text displays")
        continue
      }
      this.required(`${at}.label`, "Label", c.label)
      this.max(`${at}.label`, "Label", c.label, LIMITS.modalLabel)
      this.max(`${at}.description`, "Label description", c.description, LIMITS.modalDescription)
      const inner = c.component
      const iat = `${at}.component`
      if (!inner) {
        this.add(iat, "A label needs a component")
        continue
      }
      if (inner.type === 4) {
        this.customId(iat, inner.custom_id)
        if (inner.style !== 1 && inner.style !== 2) this.add(`${iat}.style`, "Text input style must be 1 or 2")
        this.max(`${iat}.placeholder`, "Placeholder", inner.placeholder, LIMITS.textInputPlaceholder)
        this.max(`${iat}.value`, "Value", inner.value, LIMITS.textInputLength)
        const { min_length: min, max_length: max } = inner
        if (min !== undefined && (min < 0 || min > LIMITS.textInputLength))
          this.add(`${iat}.min_length`, `Minimum length must be 0 to ${LIMITS.textInputLength}`)
        if (max !== undefined && (max < 1 || max > LIMITS.textInputLength))
          this.add(`${iat}.max_length`, `Maximum length must be 1 to ${LIMITS.textInputLength}`)
        if (min !== undefined && max !== undefined && min > max)
          this.add(`${iat}.min_length`, "Minimum length is more than maximum length")
      } else if (SELECTS.includes(inner.type) || inner.type === 21 || inner.type === 22) this.select(inner, iat)
      else if (inner.type === 19 || inner.type === 23) this.customId(iat, inner.custom_id)
      else if (inner.type === 28) {
        this.customId(iat, inner.custom_id)
        const d = inner.default
        if (d !== undefined && (typeof d !== "number" || !Number.isInteger(d) || d < 0 || d > 0xffffff))
          this.add(`${iat}.default`, "Default color must be a whole number from 0 to 16777215")
      } else this.add(iat, `Component type ${inner.type} cannot go in a label`)
    }
  }
}

export const countComponents = (list: Component[]): number =>
  list.reduce(
    (n, c) =>
      n +
      1 +
      countComponents(c.components ?? []) +
      countComponents(c.accessory ? [c.accessory] : []) +
      [...(c.type === 24 ? ((c.items ?? []) as CollapsibleItem[]) : []), ...(c.groups ?? [])].reduce(
        (m, x) => m + countComponents(x.components ?? []),
        0,
      ),
    0,
  )

export function validateMessage(doc: DesignerDoc): Issue[] {
  const c = new Checker()
  if (doc.kind === "modal") c.modal(doc.modal)
  else c.message(doc.message)
  return c.issues
}
