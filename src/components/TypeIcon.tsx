import {
  Aperture, AudioLines, BookOpen, BriefcaseBusiness, Brush, Camera,
  CodeXml, Coffee, FileText, Gamepad2, Headphones, Layers3,
  Mic, Music2, Package, Palette, PanelsTopLeft, PenTool,
  Presentation, Scissors, Shirt, Smartphone, Video, Wrench,
  type LucideIcon,
} from 'lucide-react'

interface IconOption {
  id: string
  name: string
  shape: LucideIcon
}

export const typeIcons: readonly IconOption[] = [
  { id: 'presentation', name: '幻灯片', shape: Presentation },
  { id: 'code', name: '代码', shape: CodeXml },
  { id: 'palette', name: '调色盘', shape: Palette },
  { id: 'panels-top-left', name: '网页', shape: PanelsTopLeft },
  { id: 'pen-tool', name: '钢笔', shape: PenTool },
  { id: 'brush', name: '画笔', shape: Brush },
  { id: 'camera', name: '相机', shape: Camera },
  { id: 'video', name: '摄像机', shape: Video },
  { id: 'aperture', name: '镜头', shape: Aperture },
  { id: 'music', name: '音符', shape: Music2 },
  { id: 'mic', name: '麦克风', shape: Mic },
  { id: 'headphones', name: '耳机', shape: Headphones },
  { id: 'audio', name: '声波', shape: AudioLines },
  { id: 'file-text', name: '文稿', shape: FileText },
  { id: 'book', name: '书本', shape: BookOpen },
  { id: 'layers', name: '图层', shape: Layers3 },
  { id: 'smartphone', name: '手机', shape: Smartphone },
  { id: 'gamepad', name: '手柄', shape: Gamepad2 },
  { id: 'shirt', name: '服装', shape: Shirt },
  { id: 'scissors', name: '裁剪', shape: Scissors },
  { id: 'wrench', name: '工具', shape: Wrench },
  { id: 'package', name: '包裹', shape: Package },
  { id: 'coffee', name: '咖啡', shape: Coffee },
  { id: 'briefcase', name: '公文包', shape: BriefcaseBusiness },
]

interface TypeIconProps {
  icon: string
  size?: number
  className?: string
  strokeWidth?: number
}

export function TypeIcon({ icon, size = 20, className, strokeWidth = 1.8 }: TypeIconProps) {
  const Shape = typeIcons.find((option) => option.id === icon)?.shape ?? BriefcaseBusiness
  return <Shape aria-hidden="true" size={size} strokeWidth={strokeWidth} className={className} />
}
