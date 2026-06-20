create index if not exists idx_tasks_owner on tasks(owner);
create index if not exists idx_tasks_status on tasks(status);
create index if not exists idx_tasks_scope on tasks(scope);
create index if not exists idx_logs_userid on logs(userid);
create index if not exists idx_users_username on users(username);
create index if not exists idx_tasks_assigned on tasks using gin(assignedtoarray);
