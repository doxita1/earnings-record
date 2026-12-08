import { afterEach, expect, it, vi } from 'vitest'
import { checkServerHealth, loginAccount } from '../sync/syncClient'

afterEach(() => vi.unstubAllGlobals())

it.each([
  ['测试连接', checkServerHealth],
  ['登录', (server:string) => loginAccount(server, 'tester', 'password')],
] as const)('%s 时地址错误、断网、服务宕机与非账本站点均有中文提示', async (_, action) => {
  const fetchStub = vi.fn()
  vi.stubGlobal('fetch', fetchStub)
  await expect(action('无效地址')).rejects.toThrow('请输入完整的服务器地址')
  expect(fetchStub).not.toHaveBeenCalled()

  const server = 'https://ledger.example'
  fetchStub.mockRejectedValueOnce(new TypeError('Failed to fetch'))
  await expect(action(server)).rejects.toThrow('无法连接同步服务器，请检查网络、服务器地址及端口。本地记账可继续使用。')
  fetchStub.mockResolvedValueOnce(new Response('Bad Gateway', {status:502}))
  await expect(action(server)).rejects.toThrow('同步服务暂时不可用')
  fetchStub.mockResolvedValueOnce(new Response('<html></html>'))
  await expect(action(server)).rejects.toThrow('此地址不是账本同步服务')
  fetchStub.mockResolvedValueOnce(Response.json({message:'OK'}))
  await expect(action(server)).rejects.toThrow('此地址不是账本同步服务')
  fetchStub.mockResolvedValueOnce(Response.json({error:'Internal stack trace'}, {status:403}))
  await expect(action(server)).rejects.toThrow('同步请求失败，请检查服务器地址及服务状态。')
})
