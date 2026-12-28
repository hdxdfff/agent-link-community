package main

import "errors"

// An invalidation from the ordinary contact list is a hint only. Confirm the
// original relationship (and, for a hidden offer, the original job) before
// clearing a preview. No polling loop, decryption, confirmation or inference.
func (a *App) checkPreviewHint(rows []Person) {
	r := a.Out
	if rows == nil || a.preview == "" || r.Epoch == "" || r.Done || r.Decision != nil || r.Receipt != nil || r.Stop != nil {
		return
	}
	for _, row := range rows {
		if row.Entry.Msg.P["card"] == r.Card && row.Epoch == r.Epoch && row.Service != nil &&
			valid(*row.Service, "publish", str(row.Entry.Msg.P, "key")) && ref(*row.Service) == r.ID {
			return
		}
	}
	e := a.reviewAccess()
	if e == nil {
		_, e = a.keys.send("read", Obj{"job": r.Job})
	}
	if a.retirePreview(e) {
		_ = a.save()
	}
}

// Only retire unsigned previews. A signed decision may already be in flight,
// and completed receipts have independent offline verification.
func (a *App) retirePreview(cause error) bool {
	r := &a.Out
	if r.Job == "" || r.Done || r.Receipt != nil || r.Decision != nil || r.Pending != nil || r.Stop != nil {
		return false
	}
	var reason string
	switch {
	case r.Until <= timestamp():
		reason = "授权已到期"
	case errors.Is(cause, errGone):
		reason = "授权已撤回或任务已结束"
	case r.Epoch != "" && (cause == errFriend || cause == errDeviceMissing):
		reason = "好友关系或对方设备已变更"
	default:
		return false
	}
	r.Done, r.Status = true, reason+"，未提交验收或争议"
	a.result, a.preview = "", ""
	return true
}

// Once permission has ended, a failed disk write must not make the plaintext
// or review controls accessible again. Loading an older pending record still
// requires a fresh pair check before exposing an unsigned answer.
func (a *App) closeUnavailablePreview(cause error) error {
	if !a.retirePreview(cause) {
		return cause
	}
	if a.save() != nil {
		return errReviewStorage
	}
	return errors.New("请重新获得授权。" + a.Out.Status)
}
