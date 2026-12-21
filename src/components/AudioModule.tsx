import React from 'react';
import type { UnifiedAttachment } from '../lib/types.ts';
import type { UploadType } from '../lib/upload.ts';
import { AttachmentList, AudioWaveformPlayer } from './MediaPreview.tsx';
import { MediaUploader } from './MediaUploader.tsx';

export { AttachmentList, AudioWaveformPlayer };

export const UnifiedAttachmentUploader: React.FC<{
  uploaderName: string;
  attachments: UnifiedAttachment[];
  onChange: (next: UnifiedAttachment[]) => void;
  label?: string;
  uploadType?: UploadType;
  jobId?: string;
  creatorId?: string;
  workerId?: string;
  helperText?: string;
}> = ({
  uploaderName,
  attachments,
  onChange,
  label,
  uploadType = 'requirement',
  jobId,
  creatorId,
  workerId,
  helperText,
}) => {
  return (
    <MediaUploader
      uploaderName={uploaderName}
      attachments={attachments}
      onChange={onChange}
      label={label}
      uploadType={uploadType}
      jobId={jobId}
      creatorId={creatorId}
      workerId={workerId}
      helperText={helperText}
    />
  );
};
