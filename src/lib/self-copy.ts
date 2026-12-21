// 自分宛ての写し（自分の受信用のリレーへ送る gift wrap）。ほかの端末・ほかの画面のメッセージに、送ったメッセージを出すためのもの。
// 送るときに自分の受信用のリレーがまだ分からなかった、または届かなかった写しは、あとで送り直す（issue #20）。
import type { Message } from './db'

/**
 * 送り直す写しがあるメッセージ。自分が送って相手に届き、包みがあり、写しがまだ届いていないもの（以前の版で送ったものも含む）。
 * 相手に届いていないもの（送信できませんでした）は、ほかの端末に「送った」と出さないよう、写しも送らない。
 */
export function selfCopiesToResend(messages: Message[], me: string): Message[] {
  return messages.filter((m) => m.from === me && m.status === 'sent' && m.wraps?.self && m.selfSent !== true)
}
