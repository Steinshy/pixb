import { createServer, type AddressInfo } from 'node:net';

/** A small mail server that takes every email, except where `answers` says otherwise. */
export async function fakeMailServer(answers: Record<string, string> = {}) {
  const emails: string[] = [];
  const commands: string[] = [];
  const server = createServer((socket) => {
    let pending = '',
      email = false;
    const say = (line: string) => socket.write(`${line}\r\n`);
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      pending += chunk.toString();
      for (;;) {
        const mark = email ? '\r\n.\r\n' : '\r\n';
        const end = pending.indexOf(mark);
        if (end < 0) return;
        const text = pending.slice(0, end);
        pending = pending.slice(end + mark.length);
        if (email) {
          emails.push(text);
          email = false;
          say('250 ok');
          continue;
        }
        commands.push(text);
        const verb = text.split(' ')[0].toUpperCase();
        email = verb === 'DATA';
        say(
          answers[verb] ?? (email ? '354 go on' : verb === 'QUIT' ? '221 bye' : '250 AUTH PLAIN'),
        );
      }
    });
    say('220 ready');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: (server.address() as AddressInfo).port,
    emails,
    commands,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
