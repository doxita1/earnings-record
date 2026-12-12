import { Capacitor, registerPlugin } from '@capacitor/core'

const backupFiles = registerPlugin<{
  save: (options: { content: string; mime: string; name: string }) => Promise<void>
}>('BackupFiles')

export async function download(content: string, mime: string, name: string) {
  if (Capacitor.getPlatform() === 'android') {
    return backupFiles.save({ content, mime: mime.split(';')[0], name })
  }
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
