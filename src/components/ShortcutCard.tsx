import { Keyboard } from 'lucide-react'
import { Modal } from './Modal'

const shortcuts = [
  ['N', '记一笔'], ['P', '新建待收款'], ['R', '记一笔跑单'], ['S', '立即同步'], ['/', '搜索明细'],
  ['G', '设定阶段目标'], ['Esc', '关闭弹窗'],
]

export function ShortcutCard({ onClose }: { onClose: () => void }) {
  return <Modal title="快捷键" mark={<Keyboard size={20}/>} busy={false} onClose={onClose}>
    <dl className="shortcut-list">
      {shortcuts.map(([key, action]) => <div key={key}><dt>{action}</dt><dd><kbd>{key}</kbd></dd></div>)}
    </dl>
  </Modal>
}
