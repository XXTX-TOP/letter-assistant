"""Generate a minimal native Xcode project from the explicit store source list."""
from pathlib import Path
import hashlib
import plistlib
import shutil


def create(project_dir, info, sources, resources, entitlements, team):
    project = project_dir/'LetterStore.xcodeproj'
    project.mkdir()
    # When the owner chooses an available App ID or increments the build in
    # Xcode, the installed metadata must match the provisioning profile.
    plist = dict(info, CFBundleIdentifier='$(PRODUCT_BUNDLE_IDENTIFIER)',
                 CFBundleVersion='$(CURRENT_PROJECT_VERSION)',
                 CFBundleShortVersionString='$(MARKETING_VERSION)',
                 CFBundleExecutable='$(EXECUTABLE_NAME)')
    (project_dir/'Info.plist').write_bytes(plistlib.dumps(plist))
    src = project_dir/'Sources'
    src.mkdir()
    for path in sources:
        shutil.copyfile(path, src/path.name)
    shutil.copyfile(entitlements, project_dir/'Store.entitlements')
    objects = {}

    def obj(kind, key, **attrs):
        uid = hashlib.sha256((kind+'/'+key).encode()).hexdigest()[:24].upper()
        if uid in objects:
            raise ValueError('Duplicate project item '+key)
        objects[uid] = dict(isa=kind, **attrs)
        return uid

    def group(name, items):
        return obj('PBXGroup', name, children=items, name=name, sourceTree='<group>')

    def phase(name, folder, paths):
        children, files = [], []
        for path in paths:
            relative = folder+'/'+path
            typ = {'.swift':'sourcecode.swift','.html':'text.html','.txt':'text',
                   '.icns':'image.icns','.xcprivacy':'text.xml'}[Path(path).suffix]
            ref = obj('PBXFileReference',relative,path=relative,lastKnownFileType=typ,sourceTree='<group>')
            children.append(ref)
            files.append(obj('PBXBuildFile',relative,fileRef=ref))
        return group(name,children), obj('PBX'+name+'BuildPhase',name,files=files,
                                        buildActionMask='2147483647',runOnlyForDeploymentPostprocessing='0')

    def config(name, settings):
        release = obj('XCBuildConfiguration',name,name='Release',buildSettings=settings)
        return obj('XCConfigurationList',name,buildConfigurations=[release],
                   defaultConfigurationIsVisible='0',defaultConfigurationName='Release')

    src_group, src_phase = phase('Sources','Sources',[p.name for p in sources])
    res_group, res_phase = phase('Resources','Resources',sorted(resources))
    bundle = info['CFBundleDisplayName']+'.app'
    app = obj('PBXFileReference','app',path=bundle,explicitFileType='wrapper.application',
              includeInIndex='0',sourceTree='BUILT_PRODUCTS_DIR')
    products = group('Products',[app])
    main = group('Store',[src_group,res_group,products])
    build = dict(ARCHS='arm64 x86_64', ONLY_ACTIVE_ARCH='NO', SDKROOT='macosx',
                 MACOSX_DEPLOYMENT_TARGET=info['LSMinimumSystemVersion'], SWIFT_VERSION='5.0',
                 CLANG_ENABLE_MODULES='YES', DEBUG_INFORMATION_FORMAT='dwarf-with-dsym',
                 SWIFT_COMPILATION_MODE='wholemodule', SWIFT_OPTIMIZATION_LEVEL='-O')
    target = dict(CODE_SIGN_ENTITLEMENTS='Store.entitlements', INFOPLIST_FILE='Info.plist',
                  PRODUCT_NAME=info['CFBundleDisplayName'], PRODUCT_MODULE_NAME='LetterStore',
                  EXECUTABLE_NAME=info['CFBundleExecutable'], MARKETING_VERSION=info['CFBundleShortVersionString'],
                  CURRENT_PROJECT_VERSION=info['CFBundleVersion'], PRODUCT_BUNDLE_IDENTIFIER=info['CFBundleIdentifier'],
                  GENERATE_INFOPLIST_FILE='NO', SKIP_INSTALL='NO', INSTALL_PATH='/Applications',
                  ENABLE_APP_SANDBOX='YES', ENABLE_HARDENED_RUNTIME='YES',
                  ENABLE_USER_SELECTED_FILES='readwrite', ENABLE_OUTGOING_NETWORK_CONNECTIONS='YES',
                  ENABLE_INCOMING_NETWORK_CONNECTIONS='NO', CODE_SIGN_STYLE='Automatic',
                  LD_RUNPATH_SEARCH_PATHS='$(inherited) @executable_path/../Frameworks',
                  SWIFT_ACTIVE_COMPILATION_CONDITIONS='MAC_APP_STORE', OTHER_SWIFT_FLAGS='-parse-as-library')
    if team:
        target['DEVELOPMENT_TEAM']=team
    tid = obj('PBXNativeTarget','app',name='LetterStore',productName=info['CFBundleDisplayName'],
              buildConfigurationList=config('target',target),buildPhases=[src_phase,res_phase],
              buildRules=[],dependencies=[],productReference=app,productType='com.apple.product-type.application')
    pid = obj('PBXProject','store',attributes={'BuildIndependentTargetsInParallel':'YES'},
              buildConfigurationList=config('project',build),compatibilityVersion='Xcode 14.0',
              developmentRegion='zh-Hans',knownRegions=['zh-Hans','Base'],mainGroup=main,
              productRefGroup=products,projectDirPath='',projectRoot='',targets=[tid])
    # PBX expects string scalars even when property-list syntax permits integers.
    data = dict(archiveVersion='1',classes={},objectVersion='56',objects=objects,rootObject=pid)
    (project/'project.pbxproj').write_bytes(plistlib.dumps(data))
    schemes = project/'xcshareddata/xcschemes'
    schemes.mkdir(parents=True)
    (schemes/'LetterStore.xcscheme').write_text(f'''<?xml version="1.0" encoding="UTF-8"?>
<Scheme version="1.7">
 <BuildAction parallelizeBuildables="YES" buildImplicitDependencies="YES"><BuildActionEntries>
  <BuildActionEntry buildForTesting="NO" buildForRunning="YES" buildForProfiling="YES" buildForArchiving="YES" buildForAnalyzing="YES">
   <BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="{tid}" BuildableName="{bundle}"
     BlueprintName="LetterStore" ReferencedContainer="container:LetterStore.xcodeproj"/>
  </BuildActionEntry>
 </BuildActionEntries></BuildAction>
 <LaunchAction buildConfiguration="Release" selectedDebuggerIdentifier="" selectedLauncherIdentifier="Xcode.IDEFoundation.Launcher.PosixSpawn" launchStyle="0" useCustomWorkingDirectory="NO" ignoresPersistentStateOnLaunch="NO">
  <BuildableProductRunnable runnableDebuggingMode="0">
   <BuildableReference BuildableIdentifier="primary" BlueprintIdentifier="{tid}" BuildableName="{bundle}"
     BlueprintName="LetterStore" ReferencedContainer="container:LetterStore.xcodeproj"/>
  </BuildableProductRunnable>
 </LaunchAction>
 <ArchiveAction buildConfiguration="Release" revealArchiveInOrganizer="YES"/>
</Scheme>
''',encoding='utf-8')
    return project
