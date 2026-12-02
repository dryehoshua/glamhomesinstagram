"""Internal SMTP adapter. Reads credentials on stdin; never logs mail or credentials."""
import sys, json, ssl, smtplib
from email.message import EmailMessage

data = json.load(sys.stdin)
message = EmailMessage()
message['From'] = data['from']
message['To'] = data['to']
message['Subject'] = 'Glam Homes: solicitud de atención humana en Instagram'
message['Message-ID'] = data['messageId']
message.set_content(data['text'])
try:
    if data['port'] == 465:
        server = smtplib.SMTP_SSL(data['host'], data['port'], timeout=12, context=ssl.create_default_context())
    else:
        server = smtplib.SMTP(data['host'], data['port'], timeout=12)
        server.ehlo()
        server.starttls(context=ssl.create_default_context())
        server.ehlo()
    with server:
        server.login(data['user'], data['password'])
        rejected = server.send_message(message)
        print(json.dumps({'accepted': not bool(rejected)}))
except Exception:
    print(json.dumps({'accepted': False, 'uncertain': True}))
