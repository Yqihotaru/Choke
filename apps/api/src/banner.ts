// 放在 index.ts 的第一个 import：进程一启动就先出 Logo，后面加载内容、连数据库的时候窗口里不至于一片空白
import { printLogo } from "./dev-console"

printLogo()
