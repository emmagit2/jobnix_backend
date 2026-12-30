 // lib/notificationEmail.js
// isMessage: true keeps the message private (nothing from it goes into the email).
import { shell, button, small, tracker, esc } from "./emailTemplates.js";
import { card } from "./emailCards.js";

export const notificationEmail = ({ title, body = "", url, firstName, isMessage = false }) => {
  const heading = isMessage
    ? (firstName ? `${firstName}, a message is waiting for you` : "A message is waiting for you")
    : "You have a new update";
  const subject = isMessage ? "A message is waiting for you on Jobnix" : `Jobnix: ${title}`;
  const preheader = isMessage ? "Open your inbox to read it." : body;
  const buttonLabel = isMessage ? "Open my messages" : "View on Jobnix";
  const privateText = "Your message is kept private. Sign in to read it and reply.";

  const html = shell({
    preheader,
    kicker: isMessage ? "New message" : "Notification",
    heading,
    body: card({
        title: isMessage ? "Private message" : title,
        body: esc(isMessage ? privateText : body).replace(/\r?\n/g, "<br>"),
        left: "JOBNIX",
        right: isMessage ? "UNREAD" : "NEW",
      }) +
      (isMessage ? tracker(["Received", "Read", "Reply"]) : "") +
      button(url, buttonLabel) +
      small(`Button not working? <a href="${esc(url)}" style="color:#0d3468;word-break:break-all">${esc(url)}</a>`),
  });
  const text = [isMessage ? heading : title, isMessage ? privateText : body, `${buttonLabel}: ${url}`].join("\n\n");

  return { subject, html, text };
};