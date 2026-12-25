/** Why a request is refused, in words for whoever sent it, and with which status. What is in `more` goes along with the answer. */
export class Refused extends Error {
  constructor(readonly status: number, message: string, readonly more: object = {}) {
    super(message);
  }
}
