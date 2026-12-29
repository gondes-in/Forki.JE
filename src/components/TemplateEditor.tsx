
    const pad = Math.round(width * 0.03);
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(4, Math.round(width * 0.004));
    ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 10]);
    ctx.strokeRect(pad * 1.6, pad * 1.6, width - pad * 3.2, height - pad * 3.2);
    ctx.setLineDash([]);

    ctx.fillStyle = accentColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(width * 0.026)}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillText(title, width / 2, height * 0.44);

    ctx.fillStyle = '#64748B';
    ctx.font = `500 ${Math.round(width * 0.015)}px "Plus Jakarta Sans", Arial, sans-serif`;
    ctx.fillText(subtitle, width / 2, height * 0.52);

    return canvas.toDataURL('image/png');
  };

  const handleDownloadMemberFront = () => {
    triggerDataDownload(
      memberCardTemplates.frontDataUrl || FORKI_CARD_TEMPLATE_URL,
      'Template_Kartu_Anggota_Depan_FORKI_Jepara.png'
    );
  };

  const handleDownloadMemberBack = () => {
    const src =
      memberCardTemplates.backDataUrl ||
      buildBlankTemplatePng(
        1600,
        1011,
        'TEMPLATE KARTU ANGGOTA — TAMPAK BELAKANG',
        'FORKI KABUPATEN JEPARA  •  Ukuran 1600 x 1011 px (Tata Tertib / Stempel / Tanda Tangan)',
        '#7D0606'
      );
    if (src) triggerDataDownload(src, 'Template_Kartu_Anggota_Belakang_FORKI_Jepara.png');
  };

  const handleDownloadCertFront = () => {
    if (config.customBgDataUrl) {
      triggerDataDownload(config.customBgDataUrl, 'Template_Sertifikat_Depan_FORKI_Jepara.png');
      return;
    }
    const canvas = canvasRef.current;
    if (canvas) {
      triggerDataDownload(
        canvas.toDataURL('image/png'),
        'Template_Sertifikat_Depan_FORKI_Jepara.png'
      );
    }
  };

  const handleDownloadCertBack = () => {
    const src =
      config.customBgBackDataUrl ||
      buildBlankTemplatePng(
        CERT_WIDTH,
        CERT_HEIGHT,
        'TEMPLATE SERTIFIKAT — TAMPAK BELAKANG',
        'FORKI KABUPATEN JEPARA  •  Ukuran A4 Lanskap 2480 x 1754 px (Daftar Nilai / Materi)',
        '#1E3A5F'
      );
    if (src) triggerDataDownload(src, 'Template_Sertifikat_Belakang_FORKI_Jepara.png');
  };

  const baseSample = previewParticipant || PLACEHOLDER_PREVIEW;
  const sample = useMemo(
    () => ({
      ...baseSample,
      name: previewName.trim() || baseSample.name || PLACEHOLDER_PREVIEW.name,
      certificateNumber:
        previewCertNumber.trim() ||
        baseSample.certificateNumber ||
        PLACEHOLDER_PREVIEW.certificateNumber,
    }),
    [baseSample, previewName, previewCertNumber]
  );
=======
  const [drivePickerTarget, setDrivePickerTarget] = useState<{
    assetId: TemplateAssetId;
    label: string;
  } | null>(null);
  const sample = previewParticipant || PLACEHOLDER_PREVIEW;
>>>>>>> main

  useEffect(() => {
    if (templateTab !== 'certificate') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    void renderCertificateToCanvas(canvas, config, sample);
  }, [config, sample, templateTab]);

  useEffect(() => {
