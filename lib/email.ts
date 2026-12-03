import nodemailer from 'nodemailer'
import { siteConfig } from '@/lib/seo'

/** Where new-booking alerts go. Override with BOOKING_NOTIFICATION_EMAIL; defaults to the clinic inbox. */
const getBookingNotificationEmail = () =>
  process.env.BOOKING_NOTIFICATION_EMAIL?.trim() || siteConfig.email

interface BookingEmailData {
  bookingId?: string
  firstName: string
  lastName: string
  email: string
  phoneNumber: string
  serviceType: string
  appointmentType: string
  preferredDate: string
  preferredTime?: string | null
  endDate?: string | null
  serviceLocation: string
  fullAddress: string
  condition?: string | null
  medicalHistory?: string | null
  useDirectBilling: boolean
  insuranceProvider?: string | null
  policyNumber?: string | null
  groupNumber?: string | null
  emergencyContact?: string | null
  specialInstructions?: string | null
  dateOfBirth?: string | null
}

// Base URL for links in emails (reset password, etc.). Set NEXT_PUBLIC_APP_URL in .env for production.
const getAppBaseUrl = () => process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000'

// Create transporter - configure with your email service
const createTransporter = () => {
  // For Gmail, you'll need to use an App Password
  // For other services, adjust the configuration accordingly
  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_SECURE === 'true', // true for 465, false for other ports
    // Fail fast instead of hanging a serverless request if the mail server is slow.
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASSWORD, // Use App Password for Gmail
    },
  })
}

/** Escapes user-supplied text before it is placed inside HTML email bodies. */
const escapeHtml = (value: string | null | undefined) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')

/** "initial-assessment" -> "Initial Assessment" */
const toLabel = (slug: string) =>
  String(slug ?? '')
    .replace(/[-_]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase())

const LOCATION_LABELS: Record<string, string> = {
  home: 'Home',
  workplace: 'Workplace',
  'care-facility': 'Care Facility',
}
const locationLabel = (value: string) => LOCATION_LABELS[value] ?? toLabel(value)

// Booking dates are stored as UTC midnight, so format them in UTC to avoid day shifts.
const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' })

const formatPreferredDates = (start: string, end?: string | null) => {
  const from = formatDate(start)
  if (!end) return { label: 'Preferred Date', value: from }
  const to = formatDate(end)
  return from === to
    ? { label: 'Preferred Date', value: from }
    : { label: 'Preferred Dates', value: `${from} – ${to}` }
}

type EmailRow = { label: string; value: string; href?: string }
type EmailSection = { title: string; rows: EmailRow[] }

const renderSectionsHtml = (sections: EmailSection[], accent: string) =>
  sections
    .filter((section) => section.rows.length > 0)
    .map(
      (section) => `
        <div style="background:#ffffff;padding:18px 20px;margin:14px 0;border-radius:8px;border-left:4px solid ${accent};">
          <div style="font-weight:bold;color:${accent};font-size:16px;margin-bottom:10px;">${escapeHtml(section.title)}</div>
          ${section.rows
            .map((row) => {
              const value = row.href
                ? `<a href="${escapeHtml(row.href)}" style="color:${accent};">${escapeHtml(row.value)}</a>`
                : escapeHtml(row.value).replace(/\n/g, '<br>')
              return `<div style="margin:6px 0;"><strong>${escapeHtml(row.label)}:</strong> ${value}</div>`
            })
            .join('')}
        </div>`
    )
    .join('')

const renderSectionsText = (sections: EmailSection[]) =>
  sections
    .filter((section) => section.rows.length > 0)
    .map((section) => `${section.title}\n${section.rows.map((row) => `- ${row.label}: ${row.value}`).join('\n')}`)
    .join('\n\n')

const wrapEmailHtml = (opts: { accent: string; gradient: string; title: string; subtitle: string; body: string }) => `
  <!DOCTYPE html>
  <html>
    <head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
    <body style="margin:0;padding:0;background:#f3f4f6;font-family:Arial,sans-serif;line-height:1.6;color:#333;">
      <div style="max-width:640px;margin:0 auto;padding:20px;">
        <div style="background:${opts.gradient};color:#ffffff;padding:28px;text-align:center;border-radius:10px 10px 0 0;">
          <h1 style="margin:0;font-size:24px;">${escapeHtml(opts.title)}</h1>
          <p style="margin:8px 0 0;">${escapeHtml(opts.subtitle)}</p>
        </div>
        <div style="background:#f9f9f9;padding:24px 28px;border-radius:0 0 10px 10px;">
          ${opts.body}
        </div>
      </div>
    </body>
  </html>`

export const sendBookingConfirmationEmail = async (bookingData: BookingEmailData) => {
  try {
    const transporter = createTransporter()

    const patientName = [bookingData.firstName, bookingData.lastName].filter(Boolean).join(' ').trim() || 'Patient'
    const safeName = patientName.replace(/[\r\n]+/g, ' ')
    const dates = formatPreferredDates(bookingData.preferredDate, bookingData.endDate)
    const adminTo = getBookingNotificationEmail()
    const from = process.env.SMTP_FROM || process.env.SMTP_USER

    const appointmentRows: EmailRow[] = [
      { label: 'Service', value: toLabel(bookingData.serviceType) },
      { label: 'Appointment Type', value: toLabel(bookingData.appointmentType) },
      { label: dates.label, value: dates.value },
      { label: 'Location', value: locationLabel(bookingData.serviceLocation) },
      { label: 'Address', value: bookingData.fullAddress },
    ]

    const insuranceRows: EmailRow[] = bookingData.useDirectBilling
      ? [
          { label: 'Provider', value: bookingData.insuranceProvider || 'N/A' },
          { label: 'Policy Number', value: bookingData.policyNumber || 'N/A' },
          ...(bookingData.groupNumber ? [{ label: 'Group Number', value: bookingData.groupNumber }] : []),
        ]
      : []

    // ---- Patient confirmation (goes to the patient's own email) ----
    const patientSections: EmailSection[] = [
      { title: 'Appointment Details', rows: appointmentRows },
      {
        title: 'Your Contact Information',
        rows: [
          { label: 'Email', value: bookingData.email },
          { label: 'Phone', value: bookingData.phoneNumber },
        ],
      },
      { title: 'Insurance Information', rows: insuranceRows },
    ]

    const patientHtml = wrapEmailHtml({
      accent: '#059669',
      gradient: 'linear-gradient(135deg, #059669 0%, #10b981 100%)',
      title: 'Booking Request Received',
      subtitle: 'Thank you for choosing Physio Rehab at Home',
      body: `
        <p>Dear ${escapeHtml(patientName)},</p>
        <p>We have received your booking request and will contact you shortly to confirm your appointment.</p>
        ${renderSectionsHtml(patientSections, '#059669')}
        <p>Our team will review your request and contact you within 24 hours to confirm your appointment.</p>
        <p>If you have any questions, call us at ${escapeHtml(siteConfig.phoneDisplay)} or reply to this email.</p>
        <p style="margin-top:24px;">Best regards,<br>Physio Rehab at Home Team</p>`,
    })

    const patientText = [
      `Dear ${patientName},`,
      '',
      'We have received your booking request and will contact you shortly to confirm your appointment.',
      '',
      renderSectionsText(patientSections),
      '',
      'Our team will review your request and contact you within 24 hours to confirm your appointment.',
      `If you have any questions, call us at ${siteConfig.phoneDisplay} or reply to this email.`,
      '',
      'Best regards,',
      'Physio Rehab at Home Team',
    ].join('\n')

    // ---- Admin notification (goes to the clinic inbox) ----
    const adminSections: EmailSection[] = [
      {
        title: 'Patient Information',
        rows: [
          { label: 'Name', value: patientName },
          { label: 'Email', value: bookingData.email, href: `mailto:${bookingData.email}` },
          { label: 'Phone', value: bookingData.phoneNumber, href: `tel:${bookingData.phoneNumber.replace(/[^\d+]/g, '')}` },
          ...(bookingData.dateOfBirth
            ? [{ label: 'Date of Birth', value: formatDate(bookingData.dateOfBirth) }]
            : []),
          ...(bookingData.emergencyContact
            ? [{ label: 'Emergency Contact', value: bookingData.emergencyContact }]
            : []),
        ],
      },
      { title: 'Appointment Details', rows: appointmentRows },
      {
        title: 'Medical Information',
        rows: [
          ...(bookingData.condition ? [{ label: 'Condition / Reason', value: bookingData.condition }] : []),
          ...(bookingData.medicalHistory ? [{ label: 'Medical History', value: bookingData.medicalHistory }] : []),
        ],
      },
      { title: 'Insurance Information', rows: insuranceRows },
      {
        title: 'Special Instructions',
        rows: bookingData.specialInstructions
          ? [{ label: 'Notes', value: bookingData.specialInstructions }]
          : [],
      },
      ...(bookingData.bookingId
        ? [{ title: 'Reference', rows: [{ label: 'Booking ID', value: bookingData.bookingId }] }]
        : []),
    ]

    const adminUrl = `${getAppBaseUrl().replace(/\/$/, '')}/admin`

    const adminHtml = wrapEmailHtml({
      accent: '#dc2626',
      gradient: 'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)',
      title: 'New Appointment Booking',
      subtitle: `From ${patientName}`,
      body: `
        <p>Dear Team,</p>
        <p>You have received a new appointment booking request from a patient through your website.</p>
        ${renderSectionsHtml(adminSections, '#dc2626')}
        <p>Please review the booking request and follow up with the patient.</p>
        <p><a href="${escapeHtml(adminUrl)}" style="color:#dc2626;">Open the admin dashboard</a></p>`,
    })

    const adminText = [
      'Dear Team,',
      '',
      'You have received a new appointment booking request from a patient through your website.',
      '',
      renderSectionsText(adminSections),
      '',
      'Please review the booking request and follow up with the patient.',
      `Admin dashboard: ${adminUrl}`,
    ].join('\n')

    // Send both emails independently so one failure never blocks the other.
    const [patientResult, adminResult] = await Promise.allSettled([
      transporter.sendMail({
        from,
        to: bookingData.email,
        replyTo: adminTo,
        subject: 'Booking Confirmation - Physio Rehab at Home',
        html: patientHtml,
        text: patientText,
      }),
      transporter.sendMail({
        from,
        to: adminTo,
        replyTo: bookingData.email,
        subject: `New Appointment Booking – ${safeName}`,
        html: adminHtml,
        text: adminText,
      }),
    ])

    if (patientResult.status === 'rejected') {
      console.error(`Booking email: patient confirmation to ${bookingData.email} failed:`, patientResult.reason)
    }
    if (adminResult.status === 'rejected') {
      console.error(`Booking email: admin notification to ${adminTo} failed:`, adminResult.reason)
    }

    const patientEmailSent = patientResult.status === 'fulfilled'
    const adminEmailSent = adminResult.status === 'fulfilled'
    return { success: patientEmailSent && adminEmailSent, patientEmailSent, adminEmailSent }
  } catch (error) {
    console.error('Error sending booking emails:', error)
    // Don't throw error - email failure shouldn't break booking creation
    return {
      success: false,
      patientEmailSent: false,
      adminEmailSent: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    }
  }
}

export const sendPasswordResetEmail = async (email: string, resetToken: string, firstName?: string) => {
  try {
    const transporter = createTransporter()
    
    const resetUrl = `${getAppBaseUrl()}/reset-password/${resetToken}`
    
    const emailHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
            .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px; }
            .button { display: inline-block; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px; margin: 20px 0; font-weight: bold; }
            .button:hover { opacity: 0.9; }
            .info-section { background: white; padding: 20px; margin: 15px 0; border-radius: 8px; border-left: 4px solid #667eea; }
            .footer { text-align: center; margin-top: 30px; color: #666; font-size: 12px; }
            .warning { color: #e74c3c; font-size: 12px; margin-top: 15px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>Password Reset Request</h1>
              <p>We received a request to reset your password</p>
            </div>
            <div class="content">
              <p>Dear ${firstName || 'User'},</p>
              <p>You recently requested to reset your password for your Physio Rehab account. Click the button below to reset it:</p>
              
              <div style="text-align: center;">
                <a href="${resetUrl}" class="button">Reset Password</a>
              </div>
              
              <p>Or copy and paste this link into your browser:</p>
              <p style="word-break: break-all; color: #667eea;">${resetUrl}</p>
              
              <div class="warning">
                <p><strong>Important:</strong> This link will expire in 1 hour for security reasons.</p>
                <p>If you didn't request this password reset, please ignore this email. Your password will remain unchanged.</p>
              </div>
              
              <div class="footer">
                <p>Best regards,<br>Physio Rehab Team</p>
              </div>
            </div>
          </div>
        </body>
      </html>
    `
    
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: email,
      subject: 'Password Reset Request - Physio Rehab',
      html: emailHtml,
    })
    
    return { success: true }
  } catch (error) {
    console.error('Error sending password reset email:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export const sendAdminPasswordResetEmail = async (email: string, resetToken: string, name?: string) => {
  try {
    const transporter = createTransporter()
    
    const resetUrl = `${getAppBaseUrl()}/admin/reset-password/${resetToken}`
    
    const emailHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <style>
            body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
            .container { max-width: 600px; margin: 0 auto; padding: 20px; }
            .header { background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 30px; text-align: center; border-radius: 10px 10px 0 0; }
            .content { background: #f9f9f9; padding: 30px; border-radius: 0 0 10px 10px; }
            .button { display: inline-block; background: linear-gradient(135deg, #667eea 0%, #764ba2 100%); color: white; padding: 12px 30px; text-decoration: none; border-radius: 5px; margin: 20px 0; font-weight: bold; }
            .button:hover { opacity: 0.9; }
            .info-section { background: white; padding: 20px; margin: 15px 0; border-radius: 8px; border-left: 4px solid #667eea; }
            .footer { text-align: center; margin-top: 30px; color: #666; font-size: 12px; }
            .warning { color: #e74c3c; font-size: 12px; margin-top: 15px; }
          </style>
        </head>
        <body>
          <div class="container">
            <div class="header">
              <h1>Admin Password Reset Request</h1>
              <p>We received a request to reset your admin password</p>
            </div>
            <div class="content">
              <p>Dear ${name || 'Admin'},</p>
              <p>You recently requested to reset your password for your Physio Rehab admin account. Click the button below to reset it:</p>
              
              <div style="text-align: center;">
                <a href="${resetUrl}" class="button">Reset Password</a>
              </div>
              
              <p>Or copy and paste this link into your browser:</p>
              <p style="word-break: break-all; color: #667eea;">${resetUrl}</p>
              
              <div class="warning">
                <p><strong>Important:</strong> This link will expire in 1 hour for security reasons.</p>
                <p>If you didn't request this password reset, please ignore this email. Your password will remain unchanged.</p>
              </div>
              
              <div class="footer">
                <p>Best regards,<br>Physio Rehab Team</p>
              </div>
            </div>
          </div>
        </body>
      </html>
    `
    
    await transporter.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: email,
      subject: 'Admin Password Reset Request - Physio Rehab',
      html: emailHtml,
    })
    
    return { success: true }
  } catch (error) {
    console.error('Error sending admin password reset email:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}
