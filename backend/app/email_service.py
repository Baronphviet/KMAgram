import html
import logging
import smtplib
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from app.config import settings

logger = logging.getLogger(__name__)


class EmailDeliveryError(RuntimeError):
    pass


def _wrap_html(title: str, body_html: str) -> str:
    safe_title = html.escape(title)
    return f"""<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>{safe_title}</title>
</head>
<body style="margin:0;padding:24px;background:#090b0e;color:#f3f5f7;font-family:Inter,Arial,sans-serif;">
  <div style="max-width:520px;margin:0 auto;background:#111419;border:1px solid #232933;border-radius:14px;padding:28px;">
    <div style="font-size:20px;font-weight:800;letter-spacing:-0.4px;margin-bottom:18px;color:#ffffff;">
      KMAgram
    </div>
    <h1 style="font-size:18px;margin:0 0 12px;color:#f3f5f7;">{safe_title}</h1>
    <div style="font-size:14px;line-height:1.6;color:#cfd5dd;">
      {body_html}
    </div>
    <hr style="border:none;border-top:1px solid #232933;margin:24px 0 14px;" />
    <p style="font-size:12px;color:#8b949e;margin:0;">
      Đây là email tự động từ hệ thống KMAgram. Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email.
    </p>
  </div>
</body>
</html>"""


def send_email(to_email: str, subject: str, html_body: str, text_body: str) -> str:
    if not settings.smtp_host.strip():
        if settings.debug:
            logger.info("[DEV EMAIL FALLBACK] To=%s | Subject=%s\n%s", to_email, subject, text_body)
            return "console"
        raise EmailDeliveryError("Dịch vụ gửi email chưa được cấu hình.")

    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = settings.smtp_from
    msg["To"] = to_email
    msg.attach(MIMEText(text_body, "plain", "utf-8"))
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    password = settings.smtp_password.get_secret_value() if settings.smtp_password else ""
    try:
        if settings.smtp_port == 465:
            with smtplib.SMTP_SSL(settings.smtp_host, settings.smtp_port, timeout=15) as server:
                if settings.smtp_user and password:
                    server.login(settings.smtp_user, password)
                server.sendmail(settings.smtp_from, [to_email], msg.as_string())
        else:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as server:
                server.ehlo()
                if settings.smtp_use_tls:
                    server.starttls()
                    server.ehlo()
                if settings.smtp_user and password:
                    server.login(settings.smtp_user, password)
                server.sendmail(settings.smtp_from, [to_email], msg.as_string())
        return "smtp"
    except Exception as exc:
        logger.exception("SMTP delivery failed for %s", to_email)
        raise EmailDeliveryError("Không thể gửi email lúc này. Vui lòng thử lại sau.") from exc


def send_registration_otp(email: str, code: str, expires_minutes: int) -> str:
    subject = f"[KMAgram] Mã xác thực đăng ký: {code}"
    safe_code = html.escape(code)
    html_body = _wrap_html(
        "Xác thực địa chỉ email của bạn",
        (
            "<p>Cảm ơn bạn đã đăng ký tài khoản <b>KMAgram</b>. "
            "Hãy nhập mã xác thực 6 chữ số bên dưới để hoàn tất đăng ký:</p>"
            f'<div style="margin:18px 0;padding:16px;text-align:center;font-size:28px;'
            f'font-weight:800;letter-spacing:8px;background:#181d24;border-radius:10px;'
            f'border:1px solid #323b48;color:#38bdf8;">{safe_code}</div>'
            f"<p>Mã có hiệu lực trong <b>{expires_minutes} phút</b>. "
            "Không chia sẻ mã này cho bất kỳ ai.</p>"
        ),
    )
    text_body = (
        f"Mã xác thực đăng ký KMAgram của bạn là: {code}\n"
        f"Mã có hiệu lực trong {expires_minutes} phút.\n"
        "Không chia sẻ mã này cho bất kỳ ai."
    )
    return send_email(email, subject, html_body, text_body)


def send_change_password_otp(email: str, username: str, code: str, expires_minutes: int) -> str:
    subject = f"[KMAgram] Mã xác thực đổi mật khẩu: {code}"
    safe_user = html.escape(username)
    safe_code = html.escape(code)
    html_body = _wrap_html(
        "Xác nhận đổi mật khẩu",
        (
            f"<p>Xin chào <b>@{safe_user}</b>,</p>"
            "<p>Hệ thống nhận được yêu cầu đổi mật khẩu cho tài khoản của bạn. "
            "Vui lòng nhập mã xác thực 6 chữ số dưới đây để tiếp tục:</p>"
            f'<div style="margin:18px 0;padding:16px;text-align:center;font-size:28px;'
            f'font-weight:800;letter-spacing:8px;background:#181d24;border-radius:10px;'
            f'border:1px solid #323b48;color:#38bdf8;">{safe_code}</div>'
            f"<p>Mã có hiệu lực trong <b>{expires_minutes} phút</b>.</p>"
        ),
    )
    text_body = (
        f"Xin chào @{username},\n"
        f"Mã xác thực đổi mật khẩu KMAgram của bạn là: {code}\n"
        f"Mã có hiệu lực trong {expires_minutes} phút."
    )
    return send_email(email, subject, html_body, text_body)


def send_password_reset_otp(email: str, username: str, code: str, expires_minutes: int) -> str:
    subject = f"[KMAgram] Mã xác nhận quên mật khẩu: {code}"
    safe_user = html.escape(username)
    safe_code = html.escape(code)
    html_body = _wrap_html(
        "Xác nhận quên mật khẩu",
        (
            f"<p>Xin chào <b>@{safe_user}</b>,</p>"
            "<p>Hệ thống nhận được yêu cầu đặt lại mật khẩu cho tài khoản <b>KMAgram</b> của bạn. "
            "Vui lòng nhập mã xác thực 6 chữ số dưới đây trên trang đặt lại mật khẩu để tiếp tục:</p>"
            f'<div style="margin:18px 0;padding:16px;text-align:center;font-size:28px;'
            f'font-weight:800;letter-spacing:8px;background:#181d24;border-radius:10px;'
            f'border:1px solid #323b48;color:#38bdf8;">{safe_code}</div>'
            f"<p>Mã có hiệu lực trong <b>{expires_minutes} phút</b>. "
            "Không chia sẻ mã này cho bất kỳ ai.</p>"
        ),
    )
    text_body = (
        f"Xin chào @{username},\n"
        f"Mã xác nhận quên mật khẩu KMAgram của bạn là: {code}\n"
        f"Mã có hiệu lực trong {expires_minutes} phút.\n"
        "Không chia sẻ mã này cho bất kỳ ai."
    )
    return send_email(email, subject, html_body, text_body)


def send_password_reset_link(email: str, username: str, reset_url: str, expires_minutes: int) -> str:
    subject = "[KMAgram] Xác nhận quên mật khẩu & đặt lại mật khẩu"
    safe_user = html.escape(username)
    safe_url = html.escape(reset_url, quote=True)
    html_body = _wrap_html(
        "Xác nhận quên mật khẩu",
        (
            f"<p>Xin chào <b>@{safe_user}</b>,</p>"
            "<p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản KMAgram của bạn. "
            "Nhấn nút bên dưới để xác nhận và chuyển tới trang đặt mật khẩu mới:</p>"
            f'<div style="margin:22px 0;text-align:center;">'
            f'<a href="{safe_url}" style="display:inline-block;padding:12px 24px;'
            f'background:#0095f6;color:#ffffff;text-decoration:none;border-radius:8px;'
            f'font-weight:700;">Xác nhận &amp; Đặt lại mật khẩu</a></div>'
            f"<p>Liên kết này chỉ sử dụng một lần và có hiệu lực trong <b>{expires_minutes} phút</b>.</p>"
            f'<p style="word-break:break-all;font-size:12px;color:#8b949e;">Hoặc mở đường dẫn: {safe_url}</p>'
        ),
    )
    text_body = (
        f"Xin chào @{username},\n"
        f"Truy cập đường dẫn sau để xác nhận quên mật khẩu và đặt lại mật khẩu mới:\n"
        f"{reset_url}\n"
        f"Liên kết chỉ sử dụng một lần và có hiệu lực trong {expires_minutes} phút."
    )
    return send_email(email, subject, html_body, text_body)


def send_change_email_otp(
    current_email: str,
    new_email: str,
    username: str,
    code: str,
    expires_minutes: int,
) -> str:
    subject = f"[KMAgram] Mã xác thực đổi email: {code}"
    safe_user = html.escape(username)
    safe_new_email = html.escape(new_email)
    safe_code = html.escape(code)
    html_body = _wrap_html(
        "Xác nhận thay đổi địa chỉ email",
        (
            f"<p>Xin chào <b>@{safe_user}</b>,</p>"
            "<p>Hệ thống nhận được yêu cầu đổi địa chỉ email của tài khoản sang: "
            f"<b>{safe_new_email}</b>.</p>"
            "<p>Vui lòng nhập mã xác thực 6 chữ số bên dưới để xác nhận (mã được gửi tới email hiện tại của bạn):</p>"
            f'<div style="margin:18px 0;padding:16px;text-align:center;font-size:28px;'
            f'font-weight:800;letter-spacing:8px;background:#181d24;border-radius:10px;'
            f'border:1px solid #323b48;color:#38bdf8;">{safe_code}</div>'
            f"<p>Mã có hiệu lực trong <b>{expires_minutes} phút</b>. "
            "Nếu bạn không yêu cầu thay đổi này, hãy đổi mật khẩu ngay để bảo vệ tài khoản.</p>"
        ),
    )
    text_body = (
        f"Xin chào @{username},\n"
        f"Yêu cầu đổi email sang {new_email}.\n"
        f"Mã xác thực (gửi về email hiện tại): {code}\n"
        f"Mã có hiệu lực trong {expires_minutes} phút."
    )
    return send_email(current_email, subject, html_body, text_body)


def send_report_response_email(
    to_email: str,
    username: str,
    report_reason: str,
    status_label: str,
    resolution_note: str | None,
    admin_username: str,
    submitted_at: str | None = None,
    resolved_at: str | None = None,
) -> str:
    subject = f"[KMAgram] Phản hồi báo cáo: {report_reason}"
    safe_user = html.escape(username)
    safe_reason = html.escape(report_reason)
    safe_status = html.escape(status_label)
    safe_admin = html.escape(admin_username)
    note_text = (resolution_note or "Báo cáo của bạn đã được xem xét và hoàn tất xử lý.").strip()
    safe_note = html.escape(note_text).replace("\n", "<br />")
    time_html = ""
    time_text = ""
    if submitted_at:
        time_html += f'<p style="margin:0 0 6px;"><b>Thời gian gửi báo cáo:</b> {html.escape(submitted_at)}</p>'
        time_text += f"Thời gian gửi báo cáo: {submitted_at}\n"
    if resolved_at:
        time_html += f'<p style="margin:0 0 6px;"><b>Thời gian phản hồi:</b> {html.escape(resolved_at)}</p>'
        time_text += f"Thời gian phản hồi: {resolved_at}\n"
    html_body = _wrap_html(
        "Cập nhật xử lý báo cáo từ Quản trị viên",
        (
            f"<p>Xin chào <b>@{safe_user}</b>,</p>"
            f"<p>Quản trị viên <b>@{safe_admin}</b> đã hoàn tất xử lý báo cáo của bạn:</p>"
            f'<div style="margin:14px 0;padding:14px;background:#181d24;border-radius:10px;'
            f'border-left:3px solid #0095f6;">'
            f'<p style="margin:0 0 6px;"><b>Chủ đề:</b> {safe_reason}</p>'
            f'<p style="margin:0 0 6px;"><b>Trạng thái:</b> {safe_status}</p>'
            f"{time_html}"
            f'<p style="margin:0;"><b>Phản hồi:</b> {safe_note}</p>'
            "</div>"
            "<p>Bạn cũng có thể xem nội dung phản hồi này trong mục <b>Tin nhắn</b> của KMAgram.</p>"
        ),
    )
    text_body = (
        f"Xin chào @{username},\n"
        f"Quản trị viên @{admin_username} đã hoàn tất xử lý báo cáo của bạn.\n"
        f"Chủ đề: {report_reason}\n"
        f"Trạng thái: {status_label}\n"
        f"{time_text}"
        f"Phản hồi: {note_text}\n"
    )
    return send_email(to_email, subject, html_body, text_body)
