export type AppLang = 'ko' | 'zh-CN' | 'en';

export interface Translations {
  appSubtitle: string;
  offlineBadge: string;
  modeAuto: string;
  modeStaffToJianpu: string;
  modeJianpuToStaff: string;
  sampleTitle: string;
  play: string;
  stop: string;
  openFile: string;
  dropTitle: string;
  dropSubLine1: string;
  dropSubLine2: string;
  originalPreview: string;
  scoreSettings: string;
  keyLabel: string;
  keyNoAcc: string;
  timeLabel: string;
  tempoLabel: string;
  clefLabel: string;
  partLabel: string;
  statusChordOcr: string;
  chordsRead: (n: number) => string;
  chordsFailed: string;
  chordBarLabel: string;
  chordPrev: string;
  chordNext: string;
  chordSlot: (n: number) => string;
  chordPut: (n: number) => string;
  chordClearMeasure: string;
  chordStaffShow: string;
  chordStaffHide: string;
  chordUnknown: (text: string) => string;
  textSize: string;
  undo: string;
  redo: string;
  editHint: string;
  editMeasure: (n: number) => string;
  editWholeChord: string;
  editChordTone: (n: number, degree: number) => string;
  editPitchUp: string;
  editPitchDown: string;
  editOctave: string;
  editAccidental: string;
  editDuration: string;
  editDot: string;
  editRest: string;
  editAddTone: string;
  editRemoveTone: string;
  editInsert: string;
  editDelete: string;
  editClose: string;
  editBeats: (have: number, want: number) => string;
  clefPercussion: string;
  zoomLabel: string;
  perSystemLabel: string;
  perSystemAuto: string;
  showAllParts: string;
  showAllHint: string;
  clefTreble: string;
  clefBass: string;
  liveEditorTitle: string;
  saveTxt: string;
  syntaxLabel: string;
  syntaxHelp: string;
  exportMusicXml: string;
  jianpuPaneTitle: string;
  staffPaneTitle: string;
  recheckBadge: string;
  statusReady: string;
  statusDetecting: string;
  statusStaffOmr: string;
  statusJianpuOmr: string;
  statusPdfRender: string;
  statusImageLoad: string;
  statusUnsupported: string;
  statusErrorPrefix: string;
  statusSaved: string;
  statusDownloaded: string;
  statusPdfExported: string;
  statusSampleLoaded: string;
  statusKeyChanged: string;
  statusTimeChanged: string;
  statusTempoChanged: string;
  statusClefChanged: string;
  statusMusicXmlDone: string;
  statusJianpuTxtDone: string;
  omrNoStaff: string;
  omrStaffDone: (systems: number, measures: number, notes: number, rechecked: number) => string;
  omrJianpuDone: (rows: number, measures: number, notes: number, key: string, time: string) => string;
  recheckMeasureInfo: (count: number) => string;
  languageLabel: string;
  chordCardTitle: string;
  chordPlaceholder: string;
  chordBuildSheet: string;
  chordOverlay: string;
  chordClear: string;
  chordSheetBuilt: string;
  chordOverlayApplied: string;
}

export const TRANSLATIONS: Record<AppLang, Translations> = {
  ko: {
    appSubtitle: '오선보 ↔ 숫자보(간보) 변환기',
    offlineBadge: '토큰 0',
    modeAuto: '자동 감지',
    modeStaffToJianpu: '오선보 → 숫자보',
    modeJianpuToStaff: '숫자보 → 오선보',
    sampleTitle: '샘플 악보 불러오기',
    play: '미리듣기',
    stop: '정지',
    openFile: '파일 열기',
    dropTitle: '악보 파일 드래그 & 드롭',
    dropSubLine1: 'PDF · MusicXML (.xml/.mxl) · 이미지 (.png/.jpg)',
    dropSubLine2: '일반 악보 ↔ 숫자보(간보) 자동 변환',
    originalPreview: '원본 미리보기',
    scoreSettings: '악보 설정 (조표 · 박자 · 템포)',
    keyLabel: '조표 (1=Key)',
    keyNoAcc: '조표 없음',
    timeLabel: '박자표',
    tempoLabel: '템포 (♩=BPM)',
    clefLabel: '음자리표',
    partLabel: '파트 (합주보의 몇 번째 단)',
    statusChordOcr: '악보의 코드 이름을 읽는 중... (토큰 0)',
    chordsRead: (n) => `코드 ${n}개를 읽었습니다. 틀린 곳은 코드 칸에서 고쳐 주세요.`,
    chordsFailed: '코드 이름은 읽지 못했습니다 (첫 사용에는 인터넷이 필요합니다).',
    chordBarLabel: '코드',
    chordPrev: '이전 마디',
    chordNext: '다음 마디',
    chordSlot: (n) => `코드 ${n}번 칸`,
    chordPut: (n) => `${n}번 칸에 넣기`,
    chordClearMeasure: '마디 코드 지우기',
    chordStaffShow: '코드 구성음 만들기',
    chordStaffHide: '코드 구성음 숨기기',
    chordUnknown: (text) => `"${text}" 코드는 인식하지 못했습니다`,
    textSize: '화면 글씨 크기',
    undo: '실행 취소',
    redo: '다시 실행',
    editHint: '악보의 음표를 누르면 고칠 수 있습니다',
    editMeasure: (n) => `${n}마디`,
    editWholeChord: '화음 전체',
    editChordTone: (n, d) => `화음 ${n}번 음 (${d})`,
    editPitchUp: '음 올리기',
    editPitchDown: '음 내리기',
    editOctave: '옥타브',
    editAccidental: '임시표',
    editDuration: '길이',
    editDot: '점',
    editRest: '쉼표',
    editAddTone: '화음에 추가',
    editRemoveTone: '화음에서 빼기',
    editInsert: '음표 추가',
    editDelete: '삭제',
    editClose: '닫기',
    editBeats: (have, want) => `마디 박자 ${have} / ${want}`,
    clefPercussion: '타악기 음자리표',
    zoomLabel: '악보 크기',
    perSystemLabel: '한 줄 마디 수',
    perSystemAuto: '자동',
    showAllParts: '모든 보표 보기',
    showAllHint: '합주보를 인식하면 켤 수 있습니다',
    clefTreble: '높은음자리표',
    clefBass: '낮은음자리표',
    liveEditorTitle: '실시간 숫자보 편집기',
    saveTxt: 'TXT 저장',
    syntaxLabel: '문법:',
    syntaxHelp: "1~7(도~시), 0(쉼표), '(높은옥타브), ,(낮은옥타브), /(8분·밑줄1), //(16분·밑줄2), -(연장), .(점음표), #4/b7(임시표), |(마디), L:(가사)",
    exportMusicXml: 'MusicXML 내보내기',
    jianpuPaneTitle: '숫자보 (간보 · Jianpu)',
    staffPaneTitle: '일반 악보 (오선보 · Standard Staff)',
    recheckBadge: '박자 확인 필요 마디',
    statusReady: '준비 완료 — PDF, MusicXML, 이미지 파일을 드래그하거나 열어서 오선보 ↔ 숫자보를 변환하세요 (100% 로컬 · 토큰 0).',
    statusDetecting: '악보 종류(오선보 / 숫자보) 자동 판별 중...',
    statusStaffOmr: '오선보 감지됨 → 로컬 OMR 실행 중...',
    statusJianpuOmr: '숫자보 감지됨 → 로컬 OCR + 기하 분석으로 오선보 변환 중...',
    statusPdfRender: 'PDF 페이지 렌더링 중 (로컬 PDF.js)...',
    statusImageLoad: '이미지 파일 로딩 중...',
    statusUnsupported: '지원하지 않는 파일 형식입니다. PDF, MusicXML(.musicxml/.xml/.mxl), 이미지(.png/.jpg/.webp), 텍스트(.txt) 파일을 넣어주세요.',
    statusErrorPrefix: '변환 중 오류 발생',
    statusSaved: '저장 완료',
    statusDownloaded: '다운로드 완료',
    statusPdfExported: 'PDF 내보내기 완료',
    statusSampleLoaded: '샘플 악보 로드됨',
    statusKeyChanged: '조표를 변경했습니다',
    statusTimeChanged: '박자표를 변경했습니다',
    statusTempoChanged: '빠르기를 변경했습니다',
    statusClefChanged: '음자리표를 변경했습니다',
    statusMusicXmlDone: 'MusicXML 변환 완료',
    statusJianpuTxtDone: '숫자보 텍스트 불러오기 완료',
    omrNoStaff: '이미지에서 5선 오선보를 찾지 못했습니다. 해상도가 높은 악보 이미지를 사용하거나 "숫자보 → 오선보" 모드를 선택해 보세요.',
    omrStaffDone: (systems, measures, notes, rechecked) =>
      `오선보 로컬 OMR 완료: ${systems}개 단, ${measures}마디, 총 ${notes}개 음표/쉼표 인식 (박자 확인 필요 ${rechecked}마디 · 토큰 0).`,
    omrJianpuDone: (rows, measures, notes, key, time) =>
      `숫자보 로컬 OMR 완료: ${rows}개 줄, ${measures}마디, 총 ${notes}개 음표/쉼표 인식 (1=${key}, ${time} · 토큰 0).`,
    recheckMeasureInfo: (count) => `박자 확인 필요 마디: ${count}개`,
    languageLabel: '언어',
    chordCardTitle: '코드 입력 (한 마디당 1코드)',
    chordPlaceholder: '예: Cmaj7 | Am7 | Dm7 | Gsus4 | Bm7b5 | Cdim7',
    chordBuildSheet: '코드 악보 생성',
    chordOverlay: '현재 악보에 추가',
    chordClear: '지우기',
    chordSheetBuilt: '코드 악보 생성 완료 (숫자보 · 오선보 동시 표시)',
    chordOverlayApplied: '현재 악보의 마디 위에 코드를 표시했습니다'
  },
  'zh-CN': {
    appSubtitle: '五线谱 ↔ 简谱双向转换器',
    offlineBadge: '零 Token',
    modeAuto: '自动识别',
    modeStaffToJianpu: '五线谱 → 简谱',
    modeJianpuToStaff: '简谱 → 五线谱',
    sampleTitle: '加载示例乐谱',
    play: '试听',
    stop: '停止',
    openFile: '打开文件',
    dropTitle: '拖拽乐谱文件到此处',
    dropSubLine1: 'PDF · MusicXML (.xml/.mxl) · 图片 (.png/.jpg)',
    dropSubLine2: '五线谱 ↔ 简谱自动双向转换',
    originalPreview: '原图预览',
    scoreSettings: '乐谱设置 (调号 · 拍号 · 速度)',
    keyLabel: '调号 (1=Key)',
    keyNoAcc: '无升降号',
    timeLabel: '拍号',
    tempoLabel: '速度 (♩=BPM)',
    clefLabel: '谱号',
    partLabel: '声部（总谱中的第几行）',
    statusChordOcr: '正在读取乐谱上的和弦... (0 Token)',
    chordsRead: (n) => `读到 ${n} 个和弦，有误请在和弦格中修改。`,
    chordsFailed: '未能读取和弦（首次使用需要联网）。',
    chordBarLabel: '和弦',
    chordPrev: '上一小节',
    chordNext: '下一小节',
    chordSlot: (n) => `和弦第${n}格`,
    chordPut: (n) => `填入第${n}格`,
    chordClearMeasure: '清除本小节和弦',
    chordStaffShow: '生成和弦组成音',
    chordStaffHide: '隐藏和弦组成音',
    chordUnknown: (text) => `无法识别和弦 "${text}"`,
    textSize: '界面字体大小',
    undo: '撤销',
    redo: '重做',
    editHint: '点击乐谱中的音符即可修改',
    editMeasure: (n) => `第${n}小节`,
    editWholeChord: '整个和弦',
    editChordTone: (n, d) => `和弦第${n}个音 (${d})`,
    editPitchUp: '升高一级',
    editPitchDown: '降低一级',
    editOctave: '八度',
    editAccidental: '临时记号',
    editDuration: '时值',
    editDot: '附点',
    editRest: '休止符',
    editAddTone: '和弦加音',
    editRemoveTone: '和弦减音',
    editInsert: '添加音符',
    editDelete: '删除',
    editClose: '关闭',
    editBeats: (have, want) => `小节拍数 ${have} / ${want}`,
    clefPercussion: '打击乐谱号',
    zoomLabel: '乐谱大小',
    perSystemLabel: '每行小节数',
    perSystemAuto: '自动',
    showAllParts: '显示全部声部',
    showAllHint: '识别总谱后可用',
    clefTreble: '高音谱号',
    clefBass: '低音谱号',
    liveEditorTitle: '实时简谱编辑器',
    saveTxt: '保存 TXT',
    syntaxLabel: '语法:',
    syntaxHelp: "1~7(音阶), 0(休止符), '(高八度), ,(低八度), /(八分·1条下划线), //(十六分·2条下划线), -(增时线), .(附点), #4/b7(临时变音), |(小节线), L:(歌词)",
    exportMusicXml: '导出 MusicXML',
    jianpuPaneTitle: '简谱 (数字谱 · Jianpu)',
    staffPaneTitle: '五线谱 (Standard Staff)',
    recheckBadge: '需核对拍数的小节',
    statusReady: '准备就绪 — 拖入或打开 PDF、MusicXML、图片文件即可双向转换五线谱与简谱（100% 本地 · 零 Token）。',
    statusDetecting: '正在自动识别乐谱类型（五线谱 / 简谱）...',
    statusStaffOmr: '检测到五线谱 → 正在执行本地 OMR...',
    statusJianpuOmr: '检测到简谱 → 正在执行本地 OCR 与几何特征分析...',
    statusPdfRender: '正在渲染 PDF 页面（本地 PDF.js）...',
    statusImageLoad: '正在加载图片文件...',
    statusUnsupported: '不支持的文件格式。请导入 PDF、MusicXML(.musicxml/.xml/.mxl)、图片(.png/.jpg/.webp) 或文本(.txt) 文件。',
    statusErrorPrefix: '转换出错',
    statusSaved: '保存成功',
    statusDownloaded: '下载完成',
    statusPdfExported: 'PDF 导出成功',
    statusSampleLoaded: '已加载示例乐谱',
    statusKeyChanged: '已更改调号',
    statusTimeChanged: '已更改拍号',
    statusTempoChanged: '已更改速度',
    statusClefChanged: '已更改谱号',
    statusMusicXmlDone: 'MusicXML 转换完成',
    statusJianpuTxtDone: '简谱文本导入完成',
    omrNoStaff: '未在图像中检测到五线谱。请使用清晰度更高的乐谱图片，或切换为“简谱 → 五线谱”模式。',
    omrStaffDone: (systems, measures, notes, rechecked) =>
      `五线谱本地 OMR 完成：共 ${systems} 行、${measures} 小节、识别 ${notes} 个音符/休止符（${rechecked} 个小节拍数需核对 · 零 Token）。`,
    omrJianpuDone: (rows, measures, notes, key, time) =>
      `简谱本地 OMR 完成：共 ${rows} 行、${measures} 小节、识别 ${notes} 个音符/休止符（1=${key}, ${time} · 零 Token）。`,
    recheckMeasureInfo: (count) => `需核对拍数的小节：${count} 个`,
    languageLabel: '语言',
    chordCardTitle: '和弦输入（每小节 1 个和弦）',
    chordPlaceholder: '例: Cmaj7 | Am7 | Dm7 | Gsus4 | Bm7b5 | Cdim7',
    chordBuildSheet: '生成和弦谱',
    chordOverlay: '叠加到当前乐谱',
    chordClear: '清空',
    chordSheetBuilt: '已生成和弦乐谱（简谱与五线谱同步显示）',
    chordOverlayApplied: '已将和弦标记添加到当前乐谱小节上方'
  },
  en: {
    appSubtitle: 'Staff ↔ Jianpu Bidirectional Converter',
    offlineBadge: '0 Tokens',
    modeAuto: 'Auto Detect',
    modeStaffToJianpu: 'Staff → Jianpu',
    modeJianpuToStaff: 'Jianpu → Staff',
    sampleTitle: 'Load sample score',
    play: 'Play',
    stop: 'Stop',
    openFile: 'Open File',
    dropTitle: 'Drag & Drop Sheet Music',
    dropSubLine1: 'PDF · MusicXML (.xml/.mxl) · Image (.png/.jpg)',
    dropSubLine2: 'Bidirectional Staff ↔ Numbered Notation',
    originalPreview: 'Source Preview',
    scoreSettings: 'Score Settings (Key · Time · Tempo)',
    keyLabel: 'Key (1=Key)',
    keyNoAcc: 'No sharps/flats',
    timeLabel: 'Time Signature',
    tempoLabel: 'Tempo (♩=BPM)',
    clefLabel: 'Clef',
    partLabel: 'Part (staff in the full score)',
    statusChordOcr: 'Reading printed chord symbols... (0 tokens)',
    chordsRead: (n) => `Read ${n} chord symbols; correct any in the chord boxes.`,
    chordsFailed: 'Chord symbols could not be read (the first use needs internet).',
    chordBarLabel: 'Chords',
    chordPrev: 'Previous measure',
    chordNext: 'Next measure',
    chordSlot: (n) => `Chord slot ${n}`,
    chordPut: (n) => `Put in slot ${n}`,
    chordClearMeasure: 'Clear measure chords',
    chordStaffShow: 'Make chord-tone staff',
    chordStaffHide: 'Hide chord-tone staff',
    chordUnknown: (text) => `Chord "${text}" not recognised`,
    textSize: 'Interface text size',
    undo: 'Undo',
    redo: 'Redo',
    editHint: 'Click a note on a sheet to correct it',
    editMeasure: (n) => `Measure ${n}`,
    editWholeChord: 'Whole chord',
    editChordTone: (n, d) => `Chord note ${n} (${d})`,
    editPitchUp: 'Pitch up',
    editPitchDown: 'Pitch down',
    editOctave: 'Octave',
    editAccidental: 'Accidental',
    editDuration: 'Length',
    editDot: 'Dot',
    editRest: 'Rest',
    editAddTone: 'Add to chord',
    editRemoveTone: 'Remove from chord',
    editInsert: 'Add note',
    editDelete: 'Delete',
    editClose: 'Close',
    editBeats: (have, want) => `Beats ${have} / ${want}`,
    clefPercussion: 'Percussion clef',
    zoomLabel: 'Size',
    perSystemLabel: 'Measures per line',
    perSystemAuto: 'Auto',
    showAllParts: 'Show all staves',
    showAllHint: 'Available after reading a full score',
    clefTreble: 'Treble Clef',
    clefBass: 'Bass Clef',
    liveEditorTitle: 'Live Jianpu Editor',
    saveTxt: 'Save TXT',
    syntaxLabel: 'Syntax:',
    syntaxHelp: "1–7 (scale), 0 (rest), ' (octave up), , (octave down), / (8th), // (16th), - (extend), . (dot), #4/b7 (accidental), | (bar), L: (lyrics)",
    exportMusicXml: 'Export MusicXML',
    jianpuPaneTitle: 'Numbered Notation (Jianpu)',
    staffPaneTitle: 'Standard Staff Notation',
    recheckBadge: 'Measures to check',
    statusReady: 'Ready — Drop or open a PDF, MusicXML, or image file to convert Staff ↔ Jianpu (100% local · 0 tokens).',
    statusDetecting: 'Auto-detecting score type (Staff / Jianpu)...',
    statusStaffOmr: 'Staff detected → Running local OMR...',
    statusJianpuOmr: 'Jianpu detected → Running local OCR & geometry analysis...',
    statusPdfRender: 'Rendering PDF page locally (PDF.js)...',
    statusImageLoad: 'Loading image file...',
    statusUnsupported: 'Unsupported file format. Please open a PDF, MusicXML (.musicxml/.xml/.mxl), image (.png/.jpg/.webp), or text (.txt) file.',
    statusErrorPrefix: 'Conversion error',
    statusSaved: 'Saved',
    statusDownloaded: 'Downloaded',
    statusPdfExported: 'PDF exported',
    statusSampleLoaded: 'Loaded sample',
    statusKeyChanged: 'Updated key signature',
    statusTimeChanged: 'Updated time signature',
    statusTempoChanged: 'Updated tempo',
    statusClefChanged: 'Updated clef',
    statusMusicXmlDone: 'Converted MusicXML',
    statusJianpuTxtDone: 'Loaded Jianpu text',
    omrNoStaff: 'No 5-line musical staves detected. Try a higher-resolution scan or switch to "Jianpu → Staff" mode.',
    omrStaffDone: (systems, measures, notes, rechecked) =>
      `Local Staff OMR complete: ${systems} systems, ${measures} measures, ${notes} notes/rests (${rechecked} measures with beat mismatch to check · 0 tokens).`,
    omrJianpuDone: (rows, measures, notes, key, time) =>
      `Local Jianpu OMR complete: ${rows} lines, ${measures} measures, ${notes} notes/rests (1=${key}, ${time} · 0 tokens).`,
    recheckMeasureInfo: (count) => `Re-checked measures: ${count}`,
    languageLabel: 'Language',
    chordCardTitle: 'Chord Input (1 Chord / Measure)',
    chordPlaceholder: 'e.g. Cmaj7 | Am7 | Dm7 | Gsus4 | Bm7b5 | Cdim7',
    chordBuildSheet: 'Build Chord Sheet',
    chordOverlay: 'Overlay on Score',
    chordClear: 'Clear',
    chordSheetBuilt: 'Chord sheet generated (shown on both Jianpu & Staff)',
    chordOverlayApplied: 'Chords applied above current score measures'
  }
};
