package core

const (
	winAttrOffline            uint32 = 0x00001000 // FILE_ATTRIBUTE_OFFLINE
	winAttrRecallOnOpen       uint32 = 0x00040000 // FILE_ATTRIBUTE_RECALL_ON_OPEN
	winAttrRecallOnDataAccess uint32 = 0x00400000 // FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS
	winAttrCloudPlaceholder          = winAttrOffline | winAttrRecallOnOpen | winAttrRecallOnDataAccess
)

func isWindowsCloudPlaceholderAttrs(attrs uint32) bool {
	return attrs&winAttrCloudPlaceholder != 0
}
