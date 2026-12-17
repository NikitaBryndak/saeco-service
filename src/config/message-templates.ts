/**
 * Registry of every outbound message. Edit wording here only — call sites pass data, not text.
 * Templates return plain Ukrainian text.
 */

export function otpSms(code: string): string {
    return `Ваш код підтвердження Saeco Service: ${code}. Не повідомляйте цей код нікому.`;
}

export function passwordRecoverySms(code: string): string {
    return `Код для відновлення пароля Saeco Service: ${code}. Якщо це не ви — проігноруйте повідомлення.`;
}

export function activationLinkSms(name: string, link: string): string {
    const who = name.trim();
    return `${who ? `${who}, в` : "В"}ідкрийте кабінет Saeco Service та задайте пароль: ${link}`;
}

// ─── In-app notifications (repair) ───────────────────────────────────

export const notifyText = {
    newRequest: (number: string, clientName: string) => `Нова заявка ${number} від ${clientName}`,
    assigned: (number: string) => `Вам призначено заявку ${number}`,
    findingsReady: (number: string) => `Діагностику ${number} завершено — складіть кошторис`,
    quoteReady: (number: string) => `Кошторис за заявкою ${number} готовий — потрібне ваше рішення`,
    quoteApproved: (number: string) => `Кошторис ${number} погоджено`,
    quoteDeclined: (number: string) => `Кошторис ${number} відхилено`,
    partRequested: (number: string) => `Заявка ${number}: потрібна запчастина`,
    qaRequested: (number: string) => `Заявка ${number} чекає на перевірку якості`,
    qaRejected: (number: string) => `Заявку ${number} повернуто на доопрацювання`,
    ready: (number: string) => `Заявка ${number} готова до видачі`,
    cancelled: (number: string) => `Заявку ${number} скасовано`,
};
