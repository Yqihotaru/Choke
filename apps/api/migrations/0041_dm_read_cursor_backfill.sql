-- 私聊未读数改成按对话从已读游标往后数（不再扫这个人收到过的全部私聊）。
-- 前提是收件人对每个发件人都有一行游标：以后发私聊时自动建，这里给存量私聊补上，没读过的游标是 0。
-- 已经有游标的不动。
INSERT INTO chat_read_cursors (user_id, scope, last_read_id)
SELECT recipient_id, 'dm:' || sender_id, 0
FROM direct_messages
GROUP BY recipient_id, sender_id
ON CONFLICT (user_id, scope) DO NOTHING;
