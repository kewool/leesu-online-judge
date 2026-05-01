import { Injectable, Logger } from '@nestjs/common';
import nodemailer from 'nodemailer';
import { apiConfig } from './config';

type PasswordResetMailInput = {
  email: string;
  displayName: string;
  resetUrl: string;
  expiresInMinutes: number;
};

type GroupInviteMailInput = {
  email: string;
  groupName: string;
  invitedBy: string;
  inviteUrl: string;
  expiresInDays: number;
};

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  async sendPasswordReset(input: PasswordResetMailInput): Promise<boolean> {
    if (!apiConfig.mail.enabled) {
      if (apiConfig.env === 'production') {
        this.logger.error('Password reset mail is not configured.');
      } else {
        this.logger.warn(
          `Password reset link for ${input.email}: ${input.resetUrl}`,
        );
      }
      return false;
    }

    const transporter = nodemailer.createTransport({
      host: apiConfig.mail.smtpHost!,
      port: apiConfig.mail.smtpPort,
      secure: apiConfig.mail.smtpSecure,
      auth:
        apiConfig.mail.smtpUser && apiConfig.mail.smtpPassword
          ? {
              user: apiConfig.mail.smtpUser,
              pass: apiConfig.mail.smtpPassword,
            }
          : undefined,
    });

    await transporter.sendMail({
      from: formatMailFrom(apiConfig.mail.from!),
      to: input.email,
      subject: '[Leesu Online Judge] 비밀번호 재설정 안내',
      text: [
        `${input.displayName}님,`,
        '',
        '비밀번호 재설정을 요청하셨습니다.',
        `아래 링크는 ${input.expiresInMinutes}분 동안 유효합니다.`,
        '',
        input.resetUrl,
        '',
        '요청하지 않았다면 이 메일을 무시해도 됩니다.',
      ].join('\n'),
      html: [
        `<p>${escapeHtml(input.displayName)}님,</p>`,
        '<p>비밀번호 재설정을 요청하셨습니다.</p>',
        `<p>아래 링크는 ${input.expiresInMinutes}분 동안 유효합니다.</p>`,
        `<p><a href="${escapeHtml(input.resetUrl)}">비밀번호 재설정하기</a></p>`,
        '<p>요청하지 않았다면 이 메일을 무시해도 됩니다.</p>',
      ].join('\n'),
    });

    return true;
  }

  async sendGroupInvite(input: GroupInviteMailInput): Promise<boolean> {
    if (!apiConfig.mail.enabled) {
      if (apiConfig.env === 'production') {
        this.logger.error('Group invite mail is not configured.');
      } else {
        this.logger.warn(
          `Group invite link for ${input.email}: ${input.inviteUrl}`,
        );
      }
      return false;
    }

    const transporter = nodemailer.createTransport({
      host: apiConfig.mail.smtpHost!,
      port: apiConfig.mail.smtpPort,
      secure: apiConfig.mail.smtpSecure,
      auth:
        apiConfig.mail.smtpUser && apiConfig.mail.smtpPassword
          ? {
              user: apiConfig.mail.smtpUser,
              pass: apiConfig.mail.smtpPassword,
            }
          : undefined,
    });

    await transporter.sendMail({
      from: formatMailFrom(apiConfig.mail.from!),
      to: input.email,
      subject: `[Leesu Online Judge] ${input.groupName} 그룹 초대`,
      text: [
        `${input.invitedBy}님이 ${input.groupName} 그룹에 초대했습니다.`,
        '',
        `아래 링크는 ${input.expiresInDays}일 동안 유효합니다.`,
        '',
        input.inviteUrl,
        '',
        '원하지 않는 초대라면 이 메일을 무시해도 됩니다.',
      ].join('\n'),
      html: [
        `<p>${escapeHtml(input.invitedBy)}님이 <strong>${escapeHtml(input.groupName)}</strong> 그룹에 초대했습니다.</p>`,
        `<p>아래 링크는 ${input.expiresInDays}일 동안 유효합니다.</p>`,
        `<p><a href="${escapeHtml(input.inviteUrl)}">그룹 초대 수락하기</a></p>`,
        '<p>원하지 않는 초대라면 이 메일을 무시해도 됩니다.</p>',
      ].join('\n'),
    });

    return true;
  }
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatMailFrom(value: string) {
  const trimmed = value.trim();
  const mailboxMatch = trimmed.match(/^(?:"?[^"]*"?\s*)?<([^<>]+)>$/);

  if (mailboxMatch) {
    return {
      name: 'Leesu Online Judge',
      address: mailboxMatch[1].trim(),
    };
  }

  return {
    name: 'Leesu Online Judge',
    address: trimmed,
  };
}
